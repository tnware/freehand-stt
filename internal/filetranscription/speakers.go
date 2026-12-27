package filetranscription

import (
	"errors"

	"github.com/tnware/freehand-stt/internal/config"
	"go.tnw.sh/freehand/compatibility"
	"go.tnw.sh/freehand/diarization"
	"go.tnw.sh/freehand/modelprofile"
)

// fileDiarizationAvailable is shared by the capability snapshot and request
// admission. A managed endpoint is resolved only while its selection is ready.
func fileDiarizationAvailable(cfg config.Settings) bool {
	if cfg.BaseURL == "" {
		return false
	}
	contract, err := modelprofile.Resolve(cfg.ModelProfile, cfg.CompatibilityProfile, compatibility.Transcription)
	if err != nil || !contract.Profile.Capabilities.FileDiarization {
		return false
	}
	if cfg.ManagedInstanceID == "" {
		return true
	}
	instance, _, err := config.ManagedContract(cfg, cfg.ManagedInstanceID, compatibility.Diarization)
	return err == nil && instance.DiarizationModel != ""
}

// speakerPresentation takes ownership of the result for a completed file.
// Drop per-unit metadata once grouped. If labels would exceed the formatting
// budget, the workflow can still offer the original plain transcript.
func speakerPresentation(source *diarization.Result) (*diarization.Result, string) {
	if source == nil || len(source.Speakers) == 0 || len(source.Turns) == 0 {
		return nil, ""
	}
	result := *source
	result.Words, result.Segments = nil, nil
	labelled, err := result.Format(diarization.FormatOptions{View: diarization.Combined})
	if err != nil {
		return nil, ""
	}
	return &result, labelled
}

// SpeakerLabel separates the local name draft from the disambiguated label
// used in the timeline, transcript and exported text.
type SpeakerLabel struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Label string `json:"label"`
}

// SpeakerResult is fetched on demand. Status events carry the revision only.
// The original transcript already belongs to FileTranscriptionStatus.
type SpeakerResult struct {
	Generation uint64                 `json:"generation"`
	Revision   uint64                 `json:"revision"`
	Speakers   []SpeakerLabel         `json:"speakers"`
	Turns      []diarization.Turn     `json:"turns"`
	Activity   []diarization.Interval `json:"activity"`
}

type SpeakerEdit struct {
	Generation uint64 `json:"generation"`
	Revision   uint64 `json:"revision"`
	Action     string `json:"action"`
	SpeakerID  string `json:"speakerId"`
	Name       string `json:"name"`
	TurnIndex  int    `json:"turnIndex"`
}

type SpeakerFormat struct {
	Generation uint64 `json:"generation"`
	Revision   uint64 `json:"revision"`
	View       string `json:"view"`
	Timestamps bool   `json:"timestamps"`
}

var errStaleSpeakers = errors.New("the speaker result changed or is no longer available")

func (s *Service) hasSpeakersLocked(generation uint64) bool {
	return !s.closed.Load() && s.fileStatus.Phase == FileTranscriptionCompleted &&
		s.fileStatus.Generation == generation && s.fileSpeakers != nil
}

// Published results are immutable. Cloning and formatting can proceed without
// holding fileMu, even when a large transcript is cleared or replaced.
func speakerSnapshot(result *diarization.Result, generation, revision uint64) SpeakerResult {
	detached := result.Clone()
	out := SpeakerResult{
		Generation: generation, Revision: revision,
		Speakers: make([]SpeakerLabel, len(detached.Speakers)),
		Turns:    detached.Turns, Activity: detached.Activity,
	}
	for i, sp := range detached.Speakers {
		out.Speakers[i] = SpeakerLabel{ID: sp.ID, Name: sp.Name, Label: detached.DisplayName(sp.ID)}
	}
	return out
}

func (s *Service) CurrentFileSpeakers(generation uint64) (SpeakerResult, error) {
	s.fileMu.Lock()
	if !s.hasSpeakersLocked(generation) {
		s.fileMu.Unlock()
		return SpeakerResult{}, errStaleSpeakers
	}
	result, revision := s.fileSpeakers, s.fileStatus.SpeakerRevision
	s.fileMu.Unlock()
	return speakerSnapshot(result, generation, revision), nil
}

func (s *Service) speakerVersion(generation, revision uint64) (*diarization.Result, error) {
	s.fileMu.Lock()
	defer s.fileMu.Unlock()
	if !s.hasSpeakersLocked(generation) || revision != s.fileStatus.SpeakerRevision {
		return nil, errStaleSpeakers
	}
	return s.fileSpeakers, nil
}

func (edit SpeakerEdit) apply(result *diarization.Result) error {
	switch edit.Action {
	case "rename":
		if edit.TurnIndex == 0 {
			return result.Rename(edit.SpeakerID, edit.Name)
		}
	case "assign":
		if edit.Name == "" {
			return result.Reassign(edit.TurnIndex, edit.SpeakerID)
		}
	case "reset":
		if edit.SpeakerID == "" && edit.Name == "" && edit.TurnIndex == 0 {
			result.ResetAssignments()
			return nil
		}
	}
	return errors.New("invalid speaker edit")
}

// EditFileSpeakers applies one correction against an exact result revision.
// Neither the text nor the turn boundaries can be supplied by the renderer.
func (s *Service) EditFileSpeakers(edit SpeakerEdit) (SpeakerResult, error) {
	current, err := s.speakerVersion(edit.Generation, edit.Revision)
	if err != nil {
		return SpeakerResult{}, err
	}
	next := current.Clone()
	if err := edit.apply(&next); err != nil {
		return SpeakerResult{}, err
	}
	labelled, err := next.Format(diarization.FormatOptions{View: diarization.Combined})
	if err != nil {
		return SpeakerResult{}, err
	}
	s.fileMu.Lock()
	if !s.hasSpeakersLocked(edit.Generation) || current != s.fileSpeakers {
		s.fileMu.Unlock()
		return SpeakerResult{}, errStaleSpeakers
	}
	s.fileSpeakers = &next
	s.fileStatus.SpeakerRevision++
	if s.fileSpeakerHistoryID != 0 {
		s.history.UpdateSpeakerFile(s.fileSpeakerHistoryID, labelled)
	}
	// A correction changes only the speaker revision. Keep the original
	// transcript in the snapshot, without broadcasting it on every edit.
	status, changed := s.fileStatus, s.fileChanged
	status.Transcript = ""
	s.fileMu.Unlock()
	s.publishFileStatus(changed, status)
	return speakerSnapshot(&next, status.Generation, status.SpeakerRevision), nil
}

// PreviewFileSpeakers uses the exact formatter used by explicit Copy.
func (s *Service) PreviewFileSpeakers(format SpeakerFormat) (string, error) {
	result, err := s.speakerVersion(format.Generation, format.Revision)
	if err != nil {
		return "", err
	}
	switch format.View {
	case diarization.WordsOnly, diarization.Combined, diarization.WhoSpokeWhen:
	default:
		return "", errors.New("invalid speaker view")
	}
	return result.Format(diarization.FormatOptions{
		View: format.View, Timestamps: format.View == diarization.Combined && format.Timestamps,
	})
}

func (s *Service) CopyFileSpeakers(format SpeakerFormat) error {
	text, err := s.PreviewFileSpeakers(format)
	if err != nil {
		return err
	}
	if text == "" || s.input == nil {
		return errors.New("speaker transcript copy is unavailable")
	}
	// Formatting may take time. Recheck ownership before touching the clipboard.
	if _, err := s.speakerVersion(format.Generation, format.Revision); err != nil {
		return err
	}
	ctx, cancel := s.operationContext()
	defer cancel()
	return s.input.Copy(ctx, text)
}
