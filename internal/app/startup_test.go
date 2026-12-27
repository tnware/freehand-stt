package app

import (
	"testing"
	"time"

	"github.com/tnware/freehand-stt/internal/config"
)

type loadFailure string

func (f loadFailure) Error() string { return string(f) }
func (f loadFailure) ConfigurationFailure() config.LoadFailure {
	return config.LoadFailure{Kind: string(f)}
}

func TestStartupWaitsForClosingInstanceToReleaseSettings(t *testing.T) {
	want := config.Default()
	want.Language = "ja"
	calls := 0
	got, err := loadWhenReleased(func() (config.Settings, error) {
		if calls++; calls < 3 {
			return config.Settings{}, loadFailure("locked")
		}
		return want, nil
	}, time.Minute, time.Millisecond)
	if err != nil || got.Language != want.Language {
		t.Fatalf("saved settings were not loaded: %v", err)
	}
}

func TestStartupReportsSettingsThatStayLocked(t *testing.T) {
	_, err := loadWhenReleased(func() (config.Settings, error) {
		return config.Settings{}, loadFailure("locked")
	}, 5*time.Millisecond, time.Millisecond)
	if err == nil {
		t.Fatal("a database held by another process was treated as loaded")
	}
}

func TestStartupReportsUnusableSettingsWithoutWaiting(t *testing.T) {
	calls := 0
	_, err := loadWhenReleased(func() (config.Settings, error) {
		calls++
		return config.Settings{}, loadFailure("corrupt")
	}, time.Minute, time.Hour)
	if err == nil || calls != 1 {
		t.Fatalf("err=%v after %d attempts", err, calls)
	}
}
