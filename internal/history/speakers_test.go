package history

import (
	"strings"
	"testing"
	"unicode/utf8"
)

func TestSpeakerFileRetentionBudgetAndRemoval(t *testing.T) {
	details := HistoryRunDetails{Source: HistorySourceAudioFile}
	store := NewStore(true, nil)
	const raw = "Hello, 世界!"
	const initial = "Speaker 1: Hello, 世界!"
	id := store.RetainSpeakerFile(raw, initial, details)
	entries := store.Entries()
	if id == 0 || len(entries) != 1 || entries[0].Text != initial || entries[0].RawText != raw ||
		store.buffer.bytes < len(initial)+len(raw) || store.completedEntry(id) == nil {
		t.Fatal("labelled and raw versions were not both retained and budgeted")
	}
	store.UpdateSpeakerFile(id, strings.Repeat("a", MaxHistoryBytes))
	entries = store.Entries()
	if len(entries) != 1 || entries[0].SpeakerLabels || entries[0].Text != raw ||
		entries[0].CharacterCount != utf8.RuneCountInString(raw) ||
		entries[0].ProcessingStatus != HistoryProcessingNotRequested {
		t.Fatal("large labels lost the source or masqueraded as failed cleanup")
	}
	assertHistoryBudget(t, &store.buffer)
	store.UpdateSpeakerFile(id, "Kim: Hello, 世界!")
	if entry := store.completedEntry(id); !entry.SpeakerLabels || entry.Text != "Kim: Hello, 世界!" || entry.RawText != raw {
		t.Fatal("a smaller correction did not fit the retained entry")
	}
	for _, version := range []HistoryTextVersion{HistoryTextFinal, HistoryTextRaw} {
		if played, err := store.PlaybackText(id, version); err != nil || played != raw {
			t.Fatal("speech playback must exclude local names", err)
		}
	}
	assertHistoryBudget(t, &store.buffer)
	store.SetEnabled(false)
	store.SetEnabled(true)
	store.UpdateSpeakerFile(id, initial)
	if len(store.Entries()) != 0 || store.buffer.bytes != 0 {
		t.Fatal("a late correction revived disabled history")
	}
}

func TestSpeakerFileRetentionEvictsOlderEntriesByBudget(t *testing.T) {
	store := NewStore(true, nil)
	details := HistoryRunDetails{Source: HistorySourceAudioFile}
	first := store.RetainSpeakerFile("First", "Speaker 1: First", details)
	second := store.RetainSpeakerFile("Second", "Speaker 1: Second", details)
	entry := store.completedEntry(second)
	labels := strings.Repeat("x", MaxHistoryBytes-historyEntryBytes(*entry))
	store.UpdateSpeakerFile(second, labels)
	store.UpdateSpeakerFile(first, "late")
	if entries := store.Entries(); len(entries) != 1 || entries[0].ID != second || entries[0].Text != labels {
		t.Fatal("updating speaker labels ignored ordinary history eviction")
	}
	assertHistoryBudget(t, &store.buffer)
}
