package storage

import (
	"testing"

	"github.com/pressly/goose/v3"
)

func TestRecordingLimitNoLongerDependsOnSplitting(t *testing.T) {
	for saved, afterDowngrade := range map[int]int{200: 200, 900: 262} {
		s := testStore(t)
		v := loadStore(t, s)
		v.SilenceSplitting, v.MaxDurationSeconds = false, saved
		if err := s.Save(v); err != nil {
			t.Fatal(err)
		}
		s = reopen(t, s)
		if got := loadStore(t, s).MaxDurationSeconds; got != saved {
			t.Fatalf("limit %d became %d after a restart", saved, got)
		}
		p, err := goose.NewProvider(goose.DialectSQLite3, s.db, s.migrations, goose.WithLogger(goose.NopLogger()))
		if err != nil {
			t.Fatal(err)
		}
		if _, err = p.DownTo(t.Context(), 11); err != nil {
			t.Fatal(err)
		}
		// Upgrading keeps the limit an earlier version had saved.
		if got := loadStore(t, reopen(t, s)).MaxDurationSeconds; got != afterDowngrade {
			t.Fatalf("limit %d became %d, want %d", saved, got, afterDowngrade)
		}
	}
}
