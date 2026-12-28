package dictation

import (
	"time"

	"github.com/tnware/freehand-stt/internal/failure"
)

type State string

type SegmentPhase string

type VADState string

type AutoStopState string

type RecordingMode string

const (
	Idle           State = "idle"
	Recording      State = "recording"
	Transcribing   State = "transcribing"
	PostProcessing State = "post-processing"
	Ready          State = "ready-to-insert"
	Cancelling     State = "cancelling"
	Failed         State = "failed"
)

const (
	SegmentTranscribing SegmentPhase = "transcribing"
	SegmentCompleted    SegmentPhase = "completed"
)

const (
	VADSpeech  VADState = "speech"
	VADSilence VADState = "silence"
)

const (
	AutoStopWaiting   AutoStopState = "waiting-for-speech"
	AutoStopListening AutoStopState = "listening"
	AutoStopCountdown AutoStopState = "countdown"
)

const (
	RecordingToggle RecordingMode = "toggle"
	RecordingHold   RecordingMode = "hold"
)

// Outcome is something worth telling the user that is not a failure.
type Outcome string

const (
	NothingHeard   Outcome = "nothing-heard"
	TimeLimit      Outcome = "time-limit"
	CleanupEmpty   Outcome = "cleanup-empty"
	CleanupSkipped Outcome = "cleanup-skipped"
	// The copy shortcut answers through the same status, from any app.
	CopiedLast    Outcome = "copied-last"
	NothingToCopy Outcome = "nothing-to-copy"
)

type Status struct {
	Live                         bool            `json:"live"`
	LiveCaptions                 bool            `json:"liveCaptions"`
	LiveTyping                   bool            `json:"liveTyping,omitempty"` // Message describes typing while recording.
	LiveFinal                    string          `json:"liveFinal,omitempty"`
	LivePartial                  string          `json:"livePartial,omitempty"`
	Transcript                   string          `json:"transcript,omitempty"`     // Latest finished result only; replaced by the next one, Clear, or shutdown.
	TranscriptKept               bool            `json:"transcriptKept,omitempty"` // The latest run produced no text; Transcript is from the one before it.
	State                        State           `json:"state"`
	RecordingMode                RecordingMode   `json:"recordingMode,omitempty"`
	Generation                   uint64          `json:"generation"`
	StartedAt                    time.Time       `json:"startedAt,omitempty"`
	Message                      string          `json:"message,omitempty"`
	Failure                      failure.Failure `json:"failure,omitzero"` // Why the run failed, when Message is not written for people.
	Outcome                      Outcome         `json:"outcome,omitempty"`
	Attention                    bool            `json:"attention,omitempty"`     // The run finished, but Message says something the user should know.
	StartRejected                bool            `json:"startRejected,omitempty"` // Admission feedback; the retained result generation is unchanged.
	CanCancel                    bool            `json:"canCancel"`
	CanCopy                      bool            `json:"canCopy"`
	CopyExpected                 bool            `json:"copyExpected,omitempty"` // Manual copy was chosen, or there was nowhere to type, so waiting for Copy is not a problem.
	PartlyTyped                  bool            `json:"-"`                      // Live typing put some of the text in the target before it stopped.
	SegmentNumber                int             `json:"segmentNumber,omitempty"`
	SegmentPhase                 SegmentPhase    `json:"segmentPhase,omitempty"`
	VADState                     VADState        `json:"vadState,omitempty"`
	AutoStopState                AutoStopState   `json:"autoStopState,omitempty"`
	AutoStopDeadline             time.Time       `json:"autoStopDeadline,omitempty"`
	AutoStopDurationMilliseconds int             `json:"autoStopDurationMilliseconds,omitempty"`
}

func (c *recorder) publish(s Status) {
	if c.closed.Load() {
		return
	}
	if c.changed != nil {
		c.changed(s)
	}
}

func (c *recorder) currentStatus() Status { c.mu.Lock(); defer c.mu.Unlock(); return c.status }

func (c *recorder) publishVADState(gen uint64, active bool) {
	state := VADSilence
	if active {
		state = VADSpeech
	}
	c.mu.Lock()
	if c.closed.Load() || c.status.Generation != gen || c.status.State != Recording || c.status.VADState == state {
		c.mu.Unlock()
		return
	}
	c.status.VADState = state
	s := c.status
	c.mu.Unlock()
	c.publish(s)
}

func (c *recorder) publishAutoStopState(gen uint64, armed, countdown bool, remainingMilliseconds int) {
	state := AutoStopWaiting
	deadline := time.Time{}
	if armed {
		state = AutoStopListening
	}
	if countdown {
		state = AutoStopCountdown
		deadline = time.Now().UTC().Add(time.Duration(remainingMilliseconds) * time.Millisecond)
	}
	c.mu.Lock()
	if c.closed.Load() || c.status.Generation != gen || c.status.State != Recording ||
		(c.status.AutoStopState == state && c.status.AutoStopDeadline.Equal(deadline)) {
		c.mu.Unlock()
		return
	}
	c.status.AutoStopState = state
	c.status.AutoStopDeadline = deadline
	s := c.status
	c.mu.Unlock()
	c.publish(s)
}

func (c *recorder) publishSegmentProgress(gen uint64, segment int, phase SegmentPhase) {
	c.mu.Lock()
	if c.closed.Load() || c.status.Generation != gen || c.status.State != Recording {
		c.mu.Unlock()
		return
	}
	c.status.SegmentNumber = segment
	c.status.SegmentPhase = phase
	s := c.status
	c.mu.Unlock()
	c.publish(s)
}
