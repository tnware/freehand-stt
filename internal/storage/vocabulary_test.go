package storage

import (
	"github.com/tnware/freehand-stt/internal/config"
	"reflect"
	"testing"

	"github.com/pressly/goose/v3"
)

func TestSharedVocabularyRoundTrip(t *testing.T) {
	s := testStore(t)
	got := loadStore(t, s)
	got.Vocabulary = config.VocabularySettings{Terms: "Freehand\n東京\nFile term", Voice: true, Files: true, Boost: 2.5}
	if err := s.Save(got); err != nil {
		t.Fatal(err)
	}
	s = reopen(t, s)
	if loaded := loadStore(t, s); !reflect.DeepEqual(loaded, got) {
		t.Fatal("shared vocabulary did not survive restart")
	}
	got.Vocabulary.Files = false
	got.Vocabulary.Terms = "Updated\n日本語"
	if err := s.Save(got); err != nil {
		t.Fatal(err)
	}
	s = reopen(t, s)
	if loaded := loadStore(t, s); !reflect.DeepEqual(loaded, got) {
		t.Fatal("vocabulary edit did not survive restart")
	}
}

func TestUpgradeLowersOnlyTheOldDefaultVocabularyStrengths(t *testing.T) {
	for stored, want := range map[float64]float64{0: 0, 1.5: 1.5, 2: 1, 3: 1, 3.5: 3.5} {
		s := testStore(t)
		v := loadStore(t, s)
		v.Vocabulary.Boost = stored
		if err := s.Save(v); err != nil {
			t.Fatal(err)
		}
		p, err := goose.NewProvider(goose.DialectSQLite3, s.db, s.migrations, goose.WithLogger(goose.NopLogger()))
		if err != nil {
			t.Fatal(err)
		}
		if _, err = p.DownTo(t.Context(), 6); err != nil {
			t.Fatal(err)
		}
		if got := loadStore(t, reopen(t, s)).Vocabulary.Boost; got != want {
			t.Errorf("strength %v became %v, want %v", stored, got, want)
		}
	}
}
