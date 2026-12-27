package dictation

import (
	"context"
	"errors"
	"time"

	"github.com/tnware/freehand-stt/internal/audio"
	"github.com/tnware/freehand-stt/internal/diagnostics"
	"github.com/tnware/freehand-stt/internal/history"
	"github.com/tnware/freehand-stt/internal/settings"
	"go.tnw.sh/freehand/realtime"
)

type stoppedRecording struct {
	realtime   *realtime.Session
	typing     *liveDelivery
	generation uint64
	context    context.Context
	result     audio.Result
	segmented  *segmentedRun
	profile    settings.RequestProfile
	hasProfile bool
	details    history.HistoryRunDetails
	limit      bool
	automatic  bool
}

func (w *stoppedRecording) clearCredentials() {
	w.profile.STTCredential = ""
	w.profile.VoiceCredential = ""
	w.profile.PostProcessingCredential = ""
}

func (w *stoppedRecording) discard() {
	if w.realtime != nil {
		_ = w.realtime.Wait()
	}
	_ = w.typing.wait()
	w.clearCredentials()
	for index := range w.result.PCM {
		w.result.PCM[index] = 0
	}
	if w.segmented != nil {
		_ = w.segmented.wait()
	}
}

func (c *recorder) watchRecording(gen uint64, ctx context.Context, limit time.Duration, interruptions <-chan error, segmented *segmentedRun, live *realtime.Session) {
	timer := time.NewTimer(limit)
	defer timer.Stop()
	select {
	case <-timer.C:
		_ = c.stop(gen, true, false)
	case <-segmentedAutoStop(segmented):
		c.logger.Info("dictation automatic stop triggered", "generation", gen)
		_ = c.stop(gen, false, true)
	case cause, ok := <-interruptions:
		if !ok {
			cause = audio.ErrDeviceInterrupted
		}
		c.captureInterrupted(gen, microphoneFailure, cause)
	case <-realtimeFailed(live):
		c.captureInterrupted(gen, liveFailure, errors.New("live transcription connection failed"))
	case <-segmentedReady(segmented):
		result := segmented.wait()
		if result.err == nil {
			result.err = errors.New("silence-aware processor stopped unexpectedly")
		}
		c.captureInterrupted(gen, "", result.err)
	case <-ctx.Done():
	}
}

func segmentedReady(run *segmentedRun) <-chan struct{} {
	if run == nil {
		return nil
	}
	return run.ready
}

func segmentedAutoStop(run *segmentedRun) <-chan struct{} {
	if run == nil {
		return nil
	}
	return run.autoStop
}

// Failure messages name their source when it is not the transcription request,
// so the interface can say what to check. A server problem must never be
// reported as a microphone problem.
const (
	microphoneFailure = "Microphone: "
	liveFailure       = "Live transcription: "
)

func (c *recorder) captureInterrupted(gen uint64, source string, cause error) {
	c.transition.Lock()
	c.mu.Lock()
	if c.closed.Load() || c.status.Generation != gen || c.status.State != Recording {
		c.mu.Unlock()
		c.transition.Unlock()
		return
	}
	c.cancelWorkLocked()
	segmented := c.segmented
	c.segmented = nil
	typing := c.typing
	c.typing = nil
	live := c.realtime
	c.realtime = nil
	c.mu.Unlock()

	cleanupErr := c.capture.Cancel(context.Background())
	if live != nil {
		result := live.Wait()
		if source == liveFailure && result.Err != nil {
			cause = result.Err
		}
	}
	if segmented != nil {
		result := segmented.wait()
		if cause == nil || errors.Is(cause, context.Canceled) {
			cause = result.err
			source = ""
		}
	}
	if cause == nil {
		cause = cleanupErr
		source = microphoneFailure
	}
	if cause == nil {
		cause = audio.ErrDeviceInterrupted
	}

	typed := typing.wait()
	c.mu.Lock()
	if c.closed.Load() || c.status.Generation != gen || c.status.State != Recording {
		c.mu.Unlock()
		c.transition.Unlock()
		return
	}
	delete(c.targets, gen)
	delete(c.runProfiles, gen)
	delete(c.runDetails, gen)
	c.pending = ""
	message := cause.Error()
	if source == liveFailure {
		message = realtimeFailureMessage(cause)
	}
	c.status = Status{State: Failed, Generation: gen, Message: source + message}
	if typed.final != "" {
		c.pending = typed.final
		c.status.Transcript = typed.final
		c.status.CanCopy = true
		c.status.Message = liveRecoveryMessage(c.status.Message)
	}
	c.attachKeptLocked()
	s := c.status
	c.mu.Unlock()
	c.transition.Unlock()
	c.logger.Error("dictation capture interrupted", "generation", gen, "error_kind", diagnostics.ErrorKind(cause))
	c.publish(s)
}

func (c *recorder) stopCurrent() error {
	c.mu.Lock()
	g := c.status.Generation
	c.mu.Unlock()
	return c.stop(g, false, false)
}

func (c *recorder) stop(gen uint64, limit, automatic bool) error {
	work, err := c.stopCapture(gen, limit, automatic)
	if err != nil || work == nil {
		return err
	}
	if c.scheduleCompletion == nil {
		return c.completeStopped(work)
	}
	if c.scheduleCompletion(func() { _ = c.completeStopped(work) }) {
		return nil
	}
	err = errors.New("application is shutting down")
	c.fail(gen, err.Error())
	work.discard()
	return err
}

func (c *recorder) stopCapture(gen uint64, limit, automatic bool) (*stoppedRecording, error) {
	c.transition.Lock()
	c.mu.Lock()
	if c.closed.Load() || c.status.Generation != gen || c.status.State != Recording {
		c.mu.Unlock()
		c.transition.Unlock()
		return nil, nil
	}
	c.cancelRecordingWatchLocked()
	previous := c.status
	c.status = Status{State: Transcribing, Generation: gen, Message: "Transcribing", CanCancel: true,
		Live: previous.Live, LiveCaptions: previous.LiveCaptions, LiveFinal: previous.LiveFinal, LivePartial: previous.LivePartial}

	s := c.status
	ctx := c.ctx
	segmented := c.segmented
	c.segmented = nil
	live := c.realtime
	c.realtime = nil
	typing := c.typing
	profile, hasProfile := c.runProfiles[gen]
	details := c.runDetails[gen]
	if !previous.StartedAt.IsZero() {
		details.CaptureDurationMilliseconds = time.Since(previous.StartedAt).Milliseconds()
	}
	details.AutoStopped = automatic
	delete(c.runProfiles, gen)
	delete(c.runDetails, gen)
	c.mu.Unlock()
	res, err := c.capture.Stop(context.Background())
	c.transition.Unlock()
	c.publish(s)
	if err != nil {
		profile.STTCredential = ""
		profile.VoiceCredential = ""
		profile.PostProcessingCredential = ""
		c.logger.Error("dictation capture stop failed", "generation", gen, "error_kind", diagnostics.ErrorKind(err))
		c.fail(gen, microphoneFailure+err.Error())
		if live != nil {
			_ = live.Wait()
		}
		return nil, err
	}
	return &stoppedRecording{
		generation: gen,
		context:    ctx,
		result:     res,
		segmented:  segmented,
		realtime:   live,
		typing:     typing,
		profile:    profile,
		hasProfile: hasProfile,
		details:    details,
		limit:      limit || res.LimitReached,
		automatic:  automatic,
	}, nil
}
