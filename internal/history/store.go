package history

import (
	"context"
	"errors"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/tnware/freehand-stt/internal/insertion"
	"github.com/tnware/freehand-stt/internal/postprocess"
)

// Store owns the bounded, process-local transcript history. It is ordinary Go
// state, not a Wails service; the renderer API and transcript producers share
// it through constructor injection.
type Store struct {
	mu      sync.Mutex
	buffer  historyBuffer
	enabled bool
	nextID  uint64
	copier  insertion.Platform
	closed  bool
}

func NewStore(enabled bool, copier insertion.Platform) *Store {
	return &Store{enabled: enabled, copier: copier}
}

func (s *Store) SetEnabled(enabled bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.enabled = enabled
	if !enabled {
		s.buffer.clear()
	}
}

func (s *Store) Entries() []HistoryEntry {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.buffer.newestFirst()
}

func (s *Store) completedEntry(id uint64) *HistoryEntry {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed || !s.enabled || id == 0 {
		return nil
	}
	for _, entry := range s.buffer.entries {
		if entry.ID == id && entry.ProcessingStatus != HistoryProcessingPending && !entry.Details.CompletedAt.IsZero() {
			copy := cloneHistoryEntry(entry)
			return &copy
		}
	}
	return nil
}

// Begin retains a raw transcript before optional post-processing starts. A
// later processing failure can therefore never erase a successful transcript.
func (s *Store) Begin(text string, outcome HistoryOutcome, processing bool, completedAt time.Time, details HistoryRunDetails) uint64 {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed || !s.enabled || text == "" {
		return 0
	}
	s.nextID++
	status := HistoryProcessingNotRequested
	if processing {
		status = HistoryProcessingPending
	}
	if !s.buffer.add(HistoryEntry{ID: s.nextID, Text: text, RawText: text, CompletedAt: completedAt, Outcome: outcome, ProcessingStatus: status, Details: details}) {
		return 0
	}
	return s.nextID
}

// RetainSpeakerFile publishes a completed file once. The file service owns
// timing and corrections. History retains only the two copyable versions.
func (s *Store) RetainSpeakerFile(raw, labelled string, details HistoryRunDetails) uint64 {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed || !s.enabled || raw == "" {
		return 0
	}
	completed := time.Now().UTC()
	details.Processing.DeliveredCharacters = utf8.RuneCountInString(raw)
	FinalizeDetails(&details, completed, false)
	s.nextID++
	entry := HistoryEntry{
		ID: s.nextID, Text: raw, RawText: raw, CompletedAt: completed,
		Outcome: HistoryTranscribed, ProcessingStatus: HistoryProcessingNotRequested, Details: details,
	}
	if labelled != "" {
		entry.Text = labelled
		entry.SpeakerLabels = true
	}
	if !s.buffer.add(entry) {
		return 0
	}
	return entry.ID
}

// UpdateSpeakerFile never creates an entry. Disabling, clearing, deleting or
// evicting history remains authoritative even if the active file is edited.
func (s *Store) UpdateSpeakerFile(id uint64, labelled string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed || !s.enabled || id == 0 || labelled == "" {
		return
	}
	s.buffer.update(id, func(entry *HistoryEntry) {
		entry.Text = labelled
		entry.SpeakerLabels = true
	})
}

// FinalizeProcessing projects the shared cleanup decision into history. Return
// the updated run details even when retention is disabled, absent or the entry
// was removed while processing; retention must never control delivery policy.
func (s *Store) FinalizeProcessing(id uint64, raw string, outcome postprocess.Outcome, details HistoryRunDetails) HistoryRunDetails {
	status := HistoryProcessingCompleted
	processed := outcome.Text
	message := ""
	details.Processing.StartedAt = outcome.StartedAt
	details.Processing.CompletedAt = outcome.CompletedAt
	details.Processing.ElapsedMilliseconds = outcome.ElapsedMilliseconds
	details.Processing.Response = NewResponseDetails(outcome.Metadata)
	details.Processing.ErrorKind = ErrorKind(outcome.Err)
	details.Processing.ProcessedCharacters = 0
	if outcome.Err != nil {
		status = HistoryProcessingFailed
		if outcome.Cancelled {
			status = HistoryProcessingCancelled
		}
		processed = ""
		message = outcome.Err.Error()
	} else {
		details.Processing.ProcessedCharacters = utf8.RuneCountInString(processed)
	}
	details.Processing.Status = status
	if s == nil || id == 0 {
		return details
	}
	if len(message) > 256 {
		message = message[:256]
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.buffer.update(id, func(entry *HistoryEntry) {
		entry.RawText = raw
		entry.ProcessedText = processed
		entry.ProcessingStatus = status
		entry.ProcessingMessage = message
		entry.CompletedAt = time.Now().UTC()
		entry.Details = details
		if status == HistoryProcessingCompleted && processed != "" {
			entry.Text = processed
		} else {
			entry.Text = raw
		}
	})
	return details
}

func (s *Store) UpdateDetails(id uint64, details HistoryRunDetails) {
	if id == 0 {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.buffer.update(id, func(entry *HistoryEntry) { entry.Details = details })
}

func (s *Store) Finalize(id uint64, outcome HistoryOutcome, details HistoryRunDetails, completedAt time.Time, durationLimitReached bool) {
	if id == 0 {
		return
	}
	FinalizeDetails(&details, completedAt, durationLimitReached)
	s.mu.Lock()
	defer s.mu.Unlock()
	s.buffer.update(id, func(entry *HistoryEntry) {
		entry.Outcome = outcome
		entry.CompletedAt = completedAt
		entry.Details = details
		if entry.ProcessingStatus == HistoryProcessingCompleted && entry.ProcessedText != "" {
			entry.Text = entry.ProcessedText
		} else {
			entry.Text = entry.RawText
		}
	})
}

func (s *Store) Delete(id uint64) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return errors.New("application is shutting down")
	}
	if !s.buffer.remove(id) {
		return errors.New("history entry was not found")
	}
	return nil
}

func (s *Store) CopyEntry(id uint64) error { return s.CopyEntryVersion(id, HistoryTextFinal) }

// PlaybackText keeps local speaker names out of speech requests, including
// when a renderer asks for the final version instead of the original words.
func (s *Store) PlaybackText(id uint64, version HistoryTextVersion) (string, error) {
	return s.text(id, version, true)
}

func (s *Store) text(id uint64, version HistoryTextVersion, playback bool) (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return "", errors.New("application is shutting down")
	}
	for _, entry := range s.buffer.entries {
		if entry.ID != id {
			continue
		}
		var text string
		switch version {
		case HistoryTextFinal:
			text = entry.Text
			if playback && entry.SpeakerLabels {
				text = entry.RawText
			}
		case HistoryTextRaw:
			text = entry.RawText
		case HistoryTextProcessed:
			if entry.ProcessingStatus == HistoryProcessingCompleted {
				text = entry.ProcessedText
			}
		default:
			return "", errors.New("history transcript version is invalid")
		}
		if text == "" {
			return "", errors.New("history transcript version is unavailable")
		}
		return text, nil
	}
	return "", errors.New("history entry was not found")
}

func (s *Store) CopyEntryVersion(id uint64, version HistoryTextVersion) error {
	text, err := s.text(id, version, false)
	if err != nil {
		return err
	}
	return s.copier.Copy(context.Background(), text)
}

func (s *Store) Clear() {
	s.mu.Lock()
	s.buffer.clear()
	s.mu.Unlock()
}

func (s *Store) Close() {
	s.mu.Lock()
	s.closed = true
	s.buffer.clear()
	s.mu.Unlock()
}
