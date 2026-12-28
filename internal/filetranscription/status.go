package filetranscription

import (
	"context"
	"errors"

	"github.com/wailsapp/wails/v3/pkg/application"
	"go.tnw.sh/freehand/diarization"

	"github.com/tnware/freehand-stt/internal/failure"
)

// FileTranscriptionPhase identifies the current stored-audio operation stage.
type FileTranscriptionPhase string

const (
	FileTranscriptionEmpty      FileTranscriptionPhase = "empty"
	FileTranscriptionSelected   FileTranscriptionPhase = "selected"
	FileTranscriptionUploading  FileTranscriptionPhase = "uploading"
	FileTranscriptionProcessing FileTranscriptionPhase = "processing"
	FileTranscriptionStreaming  FileTranscriptionPhase = "streaming"
	FileTranscriptionCompleted  FileTranscriptionPhase = "completed"
	FileTranscriptionFailed     FileTranscriptionPhase = "failed"
	FileTranscriptionCancelling FileTranscriptionPhase = "cancelling"
)

// FileTranscriptionStatus is the bounded renderer snapshot for a Go-owned
// native file selection. It never contains the full path or audio bytes.
type FileTranscriptionStatus struct {
	Generation                  uint64                 `json:"generation"`
	Phase                       FileTranscriptionPhase `json:"phase"`
	FileName                    string                 `json:"fileName,omitempty"`
	FileSize                    int64                  `json:"fileSize,omitempty"`
	BytesUploaded               int64                  `json:"bytesUploaded,omitempty"`
	Streaming                   bool                   `json:"streaming"`
	Buffered                    bool                   `json:"buffered"`
	StreamingProfileUnavailable bool                   `json:"streamingProfileUnavailable"`
	StreamingUnavailable        bool                   `json:"streamingUnavailable"`
	StreamingNotice             string                 `json:"streamingNotice,omitempty"`
	DiarizationAvailable        bool                   `json:"diarizationAvailable,omitzero"`
	DiarizationRequested        bool                   `json:"diarizationRequested,omitzero"`
	SpeakerRevision             uint64                 `json:"speakerRevision,omitzero"`
	Transcript                  string                 `json:"transcript,omitempty"`
	TranscriptRevision          uint64                 `json:"transcriptRevision"`
	TranscriptKept              bool                   `json:"transcriptKept,omitzero"`
	Message                     string                 `json:"message,omitempty"`
	Failure                     failure.Failure        `json:"failure,omitzero"` // Why it failed, when Message is not written for people.
	CanStart                    bool                   `json:"canStart"`
	CanCancel                   bool                   `json:"canCancel"`
	CanCopy                     bool                   `json:"canCopy"`
}

// FileTranscriptionDelta is the incremental renderer contract for streamed
// transcript text. The complete status remains available as a binding snapshot
// and is emitted once more when the operation reaches a terminal phase.
type FileTranscriptionDelta struct {
	Generation uint64 `json:"generation"`
	Revision   uint64 `json:"revision"`
	Text       string `json:"text"`
}

func init() {
	application.RegisterEvent[FileTranscriptionDelta](DeltaEvent)
}

// snapshotFileStatusLocked materializes the accumulated transcript only at a
// real status boundary or an explicit snapshot request. Streaming deltas never
// copy the growing transcript into FileTranscriptionStatus.
func (s *Service) snapshotFileStatusLocked() FileTranscriptionStatus {
	// Normalize the zero-value service state at the shared wire boundary so
	// capability events and binding responses agree before any file is chosen.
	status := s.fileStatus
	if status.Phase == "" {
		status.Phase = FileTranscriptionEmpty
	}
	status.Transcript = s.fileTranscript.String()
	status.TranscriptRevision = s.fileTranscriptRevision
	return status
}

func (s *Service) resetFileTranscriptLocked(text string) {
	s.fileSpeakers = nil
	s.fileSpeakerHistoryID = 0
	s.fileStatus.SpeakerRevision = 0
	s.fileTranscript.Reset()
	_, _ = s.fileTranscript.WriteString(text)
	s.fileTranscriptRevision = 0
	s.fileTranscriptLimitHit = false
	s.fileStatus.Transcript = text
	s.fileStatus.TranscriptRevision = 0
}

// keptTranscript holds a file's finished transcript while the same file is
// transcribed again. A run that ends without text gives it back. It lives in
// memory only and is dropped with the selection.
type keptTranscript struct {
	text            string
	speakers        *diarization.Result
	speakerRevision uint64
	historyID       uint64
}

func (s *Service) keepFileTranscriptLocked() {
	s.fileKept = keptTranscript{
		text: s.fileTranscript.String(), speakers: s.fileSpeakers,
		speakerRevision: s.fileStatus.SpeakerRevision, historyID: s.fileSpeakerHistoryID,
	}
}

// restoreKeptTranscriptLocked shows the earlier transcript beside the outcome
// of a run that produced none, and reports whether there was one.
func (s *Service) restoreKeptTranscriptLocked() bool {
	kept := s.fileKept
	s.fileKept = keptTranscript{}
	if kept.text == "" {
		return false
	}
	s.replaceFileTranscriptLocked(kept.text)
	s.fileSpeakers = kept.speakers
	s.fileSpeakerHistoryID = kept.historyID
	s.fileStatus.SpeakerRevision = kept.speakerRevision
	s.fileStatus.TranscriptKept = true
	return true
}

// fileFinishedLocked reports whether a whole result is on screen, from this
// run or kept from an earlier one.
func (s *Service) fileFinishedLocked() bool {
	return s.fileStatus.Phase == FileTranscriptionCompleted || s.fileStatus.TranscriptKept
}

func (s *Service) replaceFileTranscriptLocked(text string) {
	s.fileTranscript.Reset()
	_, _ = s.fileTranscript.WriteString(text)
	s.fileTranscriptRevision++
	s.fileStatus.Transcript = text
	s.fileStatus.TranscriptRevision = s.fileTranscriptRevision
}

// CurrentFileTranscription returns the latest stored-audio operation snapshot.
func (s *Service) CurrentFileTranscription() FileTranscriptionStatus {
	// A local server can start or stop without a settings change. Resolve the
	// current profile outside fileMu, preserving the active job's snapshot.
	available := !s.closed.Load() && fileDiarizationAvailable(s.current())
	s.fileMu.Lock()
	defer s.fileMu.Unlock()
	if !filePhaseActive(s.fileStatus.Phase) {
		s.fileStatus.DiarizationAvailable = available
	}
	status := s.snapshotFileStatusLocked()
	// Settings changes keep this current; before the first one, nothing has
	// said yet what the selected model can do with a file.
	if status.Phase == FileTranscriptionEmpty && s.settings != nil {
		s.applyFileStreamingCapabilityLocked(&status, s.settings.Current())
	}
	return status
}

// PlaybackTranscript is an ordinary Go collaboration boundary. It keeps the
// retained file transcript out of renderer arguments while allowing the TTS
// feature to read the completed result when in-memory history is disabled.
func PlaybackTranscript(service *Service) (string, error) {
	if service == nil {
		return "", errors.New("audio file transcription is unavailable")
	}
	service.fileMu.Lock()
	defer service.fileMu.Unlock()
	if !service.fileFinishedLocked() || service.fileTranscript.Len() == 0 {
		return "", errors.New("no completed audio file transcript is available")
	}
	return service.fileTranscript.String(), nil
}

// CopyFileTranscript copies the completed stored-audio transcript.
func (s *Service) CopyFileTranscript() error {
	text, err := s.finishedTranscript()
	if err != nil {
		return err
	}
	return s.input.Copy(context.Background(), text)
}

func (s *Service) finishedTranscript() (string, error) {
	s.fileMu.Lock()
	defer s.fileMu.Unlock()
	if text := s.fileTranscript.String(); s.fileStatus.CanCopy && text != "" {
		return text, nil
	}
	return "", errors.New("no completed file transcript is available")
}

func (s *Service) fileTranscriptionActive() bool {
	s.fileMu.Lock()
	defer s.fileMu.Unlock()
	return filePhaseActive(s.fileStatus.Phase)
}

func filePhaseActive(phase FileTranscriptionPhase) bool {
	switch phase {
	case FileTranscriptionUploading, FileTranscriptionProcessing, FileTranscriptionStreaming, FileTranscriptionCancelling:
		return true
	default:
		return false
	}
}

func (s *Service) publishFileStatus(changed func(FileTranscriptionStatus), status FileTranscriptionStatus) {
	if changed != nil && !s.closed.Load() {
		changed(status)
	}
}

func (s *Service) publishFileDelta(changed func(FileTranscriptionDelta), delta FileTranscriptionDelta) {
	if changed != nil && !s.closed.Load() {
		changed(delta)
	}
}
