package dictation

import (
	"context"
	"errors"
	"log/slog"
	"sync"
	"sync/atomic"
	"time"

	"github.com/tnware/freehand-stt/internal/activity"
	"github.com/tnware/freehand-stt/internal/audio"
	"github.com/tnware/freehand-stt/internal/config"
	"github.com/tnware/freehand-stt/internal/history"
	"github.com/tnware/freehand-stt/internal/insertion"
	"github.com/tnware/freehand-stt/internal/postprocess"
	"github.com/tnware/freehand-stt/internal/settings"
	"github.com/wailsapp/wails/v3/pkg/application"
	"go.tnw.sh/freehand/inference"
)

// Service owns the complete live-dictation capability. recorder is an
// unexported implementation detail in this same package, not a shared runtime
// or a second service layer.
type Service struct {
	recorder     *recorder
	settings     settings.Source
	activity     *activity.Coordinator
	closed       atomic.Bool
	workerMu     sync.Mutex
	completion   chan func()
	workerDone   chan struct{}
	rootCancel   context.CancelFunc
	shutdownOnce sync.Once
	shutdownDone chan struct{}
	shutdownErr  error
}

func NewService(capture audio.Capture, input insertion.Platform, client *inference.Client, processor *postprocess.Processor, source settings.Source, profiles settings.ProfileSource, transcripts *history.Store, admission *activity.Coordinator, changed func(Status), logger *slog.Logger) *Service {
	if admission == nil {
		admission = activity.New(activity.Sources{})
	}
	if transcripts == nil {
		transcripts = history.NewStore(source.Current().HistoryEnabled, input)
	}
	service := &Service{
		recorder:     newRecorder(capture, input, client, processor, source, profiles, transcripts, changed, logger),
		settings:     source,
		activity:     admission,
		shutdownDone: make(chan struct{}),
	}
	service.recorder.scheduleCompletion = service.scheduleCompletion
	return service
}

func (s *Service) ServiceStartup(ctx context.Context, _ application.ServiceOptions) error {
	if ctx == nil {
		ctx = context.Background()
	}
	s.workerMu.Lock()
	if s.closed.Load() {
		s.workerMu.Unlock()
		return errors.New("dictation service is closed")
	}
	if s.completion != nil {
		s.workerMu.Unlock()
		return nil
	}
	root, cancel := context.WithCancel(ctx)
	s.rootCancel = cancel
	s.recorder.setRootContext(root)
	s.completion = make(chan func(), 1)
	queue := s.completion
	s.workerDone = make(chan struct{})
	done := s.workerDone
	s.workerMu.Unlock()
	go func() {
		defer close(done)
		for complete := range queue {
			complete()
		}
	}()
	return nil
}

func (s *Service) ServiceShutdown() error {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	return s.shutdown(ctx)
}

// One deadline covers transition locks, native capture teardown and completion.
// Cleanup retains ownership if a driver does not return before that deadline.
func (s *Service) shutdown(ctx context.Context) error {
	s.shutdownOnce.Do(func() {
		s.closed.Store(true)
		s.recorder.closed.Store(true)
		s.activity.Close()
		s.workerMu.Lock()
		if s.rootCancel != nil {
			s.rootCancel()
			s.rootCancel = nil
		}
		if s.completion != nil {
			close(s.completion)
			s.completion = nil
		}
		done := s.workerDone
		s.workerMu.Unlock()
		go func() {
			s.shutdownErr = s.recorder.close()
			if done != nil {
				<-done
			}
			close(s.shutdownDone)
		}()
	})
	select {
	case <-s.shutdownDone:
		return s.shutdownErr
	case <-ctx.Done():
		return errors.Join(errors.New("dictation shutdown exceeded the service deadline"), ctx.Err())
	}
}

func (s *Service) scheduleCompletion(complete func()) bool {
	s.workerMu.Lock()
	defer s.workerMu.Unlock()
	if s.closed.Load() || s.completion == nil {
		return false
	}
	select {
	case s.completion <- complete:
		return true
	default:
		return false
	}
}

// StartRecording begins microphone dictation with an explicit control mode.
// Hold-to-talk recordings end on key release and do not inherit toggle mode's
// automatic silence boundary.
func (s *Service) StartRecording(mode RecordingMode) error {
	if s.closed.Load() {
		return errors.New("application is shutting down")
	}
	attempt := s.recorder.prepareStart()
	if s.settings == nil {
		err := errors.New("complete setup before starting a recording")
		return s.recorder.rejectStart(attempt, err, "Complete setup before starting a recording.")
	}
	if err := config.ValidateVoiceRecording(s.settings.Current().VoiceTranscription); err != nil {
		return s.recorder.rejectStart(attempt, err, "Cannot start recording. Check the dictation server and model.")
	}
	release, err := s.activity.BeginRecording()
	if err != nil {
		if errors.Is(err, activity.ErrClosed) {
			return err
		}
		return s.recorder.rejectStart(attempt, err, "Cannot start recording. Finish the audio-file transcription or stop speech playback, then try again.")
	}
	defer release()
	if s.closed.Load() {
		return activity.ErrClosed
	}
	return s.recorder.startWithAttempt(mode, attempt)
}

func (s *Service) StopRecording() error {
	if s.closed.Load() {
		return errors.New("application is shutting down")
	}
	return s.recorder.stopCurrent()
}

func (s *Service) Cancel() error { return s.recorder.cancelRecording() }

func (s *Service) CopyPending() error { return s.recorder.copyPending() }

// CopyLast copies the last finished dictation. Only the shortcut uses it.
func CopyLast(service *Service) error { return service.recorder.copyLast() }

// ForgetRejection clears a refused start after what refused it changed: any
// setting for a nil cause, otherwise only a refusal for that cause.
func ForgetRejection(service *Service, cause error) {
	if service != nil && service.recorder != nil {
		service.recorder.dropRejection(cause)
	}
}

func (s *Service) CurrentStatus() Status { return s.recorder.currentStatus() }

// Snapshot is for backend collaborators and the composition root. Keeping it a
// package function avoids adding an internal-only method to the Wails surface.
func Snapshot(service *Service) Status {
	if service == nil || service.recorder == nil {
		return Status{State: Idle}
	}
	return service.recorder.currentStatus()
}

// Active exposes only the recording owner's admission predicate, not a second
// state machine in the composition root.
func Active(service *Service) bool {
	state := Snapshot(service).State
	return state != Idle && state != Failed
}

// PlaybackTranscript is a backend-only capability for the selected completed result.
// It does not require history or expose a renderer-controlled text argument.
func PlaybackTranscript(service *Service, generation uint64) (string, error) {
	if service == nil || service.recorder == nil {
		return "", errors.New("voice transcription is unavailable")
	}
	c := service.recorder
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.closed.Load() || generation != c.status.Generation || c.status.Transcript == "" || (c.status.State != Idle && c.status.State != Failed) {
		return "", errors.New("current transcript is no longer available")
	}
	return c.status.Transcript, nil
}

func (s *Service) CopyCurrent(generation uint64) error  { return s.recorder.copyCurrent(generation) }
func (s *Service) ClearCurrent(generation uint64) error { return s.recorder.clearCurrent(generation) }
