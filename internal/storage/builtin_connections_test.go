package storage

import (
	"fmt"
	"reflect"
	"testing"

	"github.com/tnware/freehand-stt/internal/config"
	"github.com/tnware/freehand-stt/internal/savedconnection"
	"go.tnw.sh/freehand/managedruntime"
)

func TestBuiltInConnectionCannotBeEditedOrDeleted(t *testing.T) {
	for _, action := range []savedconnection.Action{savedconnection.Update, savedconnection.Rename, savedconnection.Duplicate, savedconnection.Delete} {
		t.Run(string(action), func(t *testing.T) {
			s := testStore(t)
			v := loadStore(t, s)
			v.ManagedRuntimes = []managedruntime.Instance{{ID: "local", Name: "Local", Provider: managedruntime.NeMoSpeechCPP, Model: "nemotron-3.5"}}
			if err := s.Save(v); err != nil {
				t.Fatal(err)
			}
			c := s.ConnectionCatalog().Entries[0]
			if !c.BuiltIn {
				t.Fatal("automatic row lacks runtime ownership metadata")
			}
			d := savedconnection.Details{ManagedInstanceID: "local"}
			_, err := s.BeginConnectionChange(savedconnection.Change{Action: action, ID: c.ID, Name: "Edited", Details: &d, Uses: []savedconnection.Purpose{savedconnection.Voice}}, v)
			if err == nil {
				t.Fatalf("runtime-owned connection accepted %s", action)
			}
			if !reflect.DeepEqual(s.ConnectionCatalog().Entries[0], c) {
				t.Fatal("failed edit changed catalog")
			}
		})
	}
}

func TestBuiltInConnectionRemovalFollowsExplicitInventoryRemoval(t *testing.T) {
	s := testStore(t)
	v := loadStore(t, s)
	v.ManagedRuntimes = []managedruntime.Instance{{ID: "local", Name: "Local", Provider: managedruntime.NeMoSpeechCPP, Model: "nemotron-3.5"}}
	if err := s.Save(v); err != nil {
		t.Fatal(err)
	}
	id := s.ConnectionCatalog().Entries[0].ID
	v = selectConnection(t, s, v, savedconnection.Voice, id)
	removed := v
	removed.ManagedRuntimes = nil
	if err := s.Save(removed); err == nil {
		t.Fatal("selected runtime was removed")
	}
	v = selectConnection(t, s, v, savedconnection.Voice, "")
	v.ManagedRuntimes = nil
	if err := s.Save(v); err != nil {
		t.Fatalf("unused built-in prevented explicit inventory removal: %v", err)
	}
	loadStore(t, reopen(t, s))
	if len(s.ConnectionCatalog().Entries) != 0 {
		t.Fatal("removed runtime left a built-in row")
	}
}

func TestBuiltInsDoNotConsumeManualConnectionCapacity(t *testing.T) {
	s := testStore(t)
	v := loadStore(t, s)
	for _, purpose := range []savedconnection.Purpose{savedconnection.Voice, savedconnection.Transcription, savedconnection.Cleanup, savedconnection.Speech} {
		d := savedconnection.Extract(v, purpose)
		d.BaseURL = "https://example.test/v1"
		for n := range savedconnection.Limit(purpose) {
			var err error
			v, err = s.BeginConnectionChange(savedconnection.Change{Action: savedconnection.Create, Name: fmt.Sprintf("Manual %s %d", purpose, n), Details: &d, Uses: []savedconnection.Purpose{purpose}}, v)
			if err != nil {
				t.Fatal(err)
			}
			if err = s.Save(v); err != nil {
				t.Fatal(err)
			}
		}
	}
	// Duplicate providers remain valid durable inventory so older installations
	// can be recovered explicitly, even though new duplicates are not admitted.
	for n := range config.MaxManagedRuntimes {
		v.ManagedRuntimes = append(v.ManagedRuntimes, managedruntime.Instance{ID: fmt.Sprintf("local-%d", n), Name: fmt.Sprintf("Local %d", n), Provider: managedruntime.NeMoSpeechCPP, Model: "nemotron-3.5"})
	}
	if err := s.Save(v); err != nil {
		t.Fatal(err)
	}
	overflow := append(v.ManagedRuntimes, managedruntime.Instance{ID: "overflow", Name: "Extra", Provider: managedruntime.NeMoSpeechCPP, Model: "nemotron-3.5"})
	if config.ValidateManagedRuntimes(overflow) == nil {
		t.Fatal("accepted more local engines than the desktop can store")
	}
	before := s.ConnectionCatalog()
	if want := savedconnection.MaxPerPurpose*4 + config.MaxManagedRuntimes; len(before.Entries) != want {
		t.Fatalf("catalog has %d entries, want %d", len(before.Entries), want)
	}
	s = reopen(t, s)
	v, err := s.Load()
	if err != nil {
		t.Fatalf("automatic row exceeded manual use limit on reload: %v", err)
	}
	if !reflect.DeepEqual(s.ConnectionCatalog(), before) {
		t.Fatal("full catalog changed across reopen")
	}
	v = selectConnection(t, s, v, savedconnection.Voice, savedconnection.BuiltInID("local-0"))
	if v.VoiceTranscription.ManagedInstanceID != "local-0" {
		t.Fatal("full manual catalog prevented built-in selection")
	}
}

func TestLegacyCPUDefaultNameDoesNotBecomeConnectionBackend(t *testing.T) {
	for _, tc := range []struct {
		provider    managedruntime.ProviderID
		name, model string
		purpose     savedconnection.Purpose
	}{{managedruntime.LlamaCPP, "llama.cpp", "s1-mini", savedconnection.Cleanup}, {managedruntime.WhisperCPP, "whisper.cpp", "base", savedconnection.Voice}} {
		t.Run(tc.name, func(t *testing.T) {
			s := testStore(t)
			v := loadStore(t, s)
			i := managedruntime.Instance{ID: "local", Name: tc.name + " (CPU)", Provider: tc.provider, Model: tc.model}
			v.ManagedRuntimes = []managedruntime.Instance{i}
			if err := s.Save(v); err != nil {
				t.Fatal(err)
			}
			id := savedconnection.BuiltInID(i.ID)
			v = selectConnection(t, s, v, tc.purpose, id)
			s = reopen(t, s)
			v = loadStore(t, s)
			catalog := s.ConnectionCatalog()
			if catalog.Entries[0].Name != tc.name || catalog.Selected[tc.purpose] != id || v.ManagedRuntimes[0] != i {
				t.Fatal("legacy name leaked into display or projection rewrote identity/selection", catalog)
			}
			v.ManagedRuntimes[0].Name = "My CPU worker"
			if err := s.Save(v); err != nil {
				t.Fatal(err)
			}
			if s.ConnectionCatalog().Entries[0].Name != "My CPU worker" {
				t.Fatal("custom name was rewritten")
			}
		})
	}
}

func TestConfiguredRuntimeAutomaticallyJoinsConnectionCatalog(t *testing.T) {
	s := testStore(t)
	v := loadStore(t, s)
	instance := managedruntime.Instance{ID: "local", Name: "Local", Provider: managedruntime.NeMoSpeechCPP, Model: "nemotron-3.5"}
	v.ManagedRuntimes = []managedruntime.Instance{instance}
	if err := s.Save(v); err != nil {
		t.Fatal(err)
	}
	catalog := s.ConnectionCatalog()
	if len(catalog.Entries) != 1 {
		t.Fatalf("configured runtime needs an automatic connection, got %#v", catalog)
	}
	c := catalog.Entries[0]
	if c.ID == "" || c.Details.ManagedInstanceID != instance.ID || !c.Supports(savedconnection.Voice) || !c.Supports(savedconnection.Transcription) || c.Supports(savedconnection.Cleanup) || c.HasCredential || c.Details.BaseURL != "" {
		t.Fatalf("incorrect automatic runtime connection: %#v", c)
	}
	if len(catalog.Selected) != 0 {
		t.Fatal("runtime setup selected a task implicitly")
	}
	v = selectConnection(t, s, v, savedconnection.Voice, c.ID)
	if v.VoiceTranscription.ManagedInstanceID != instance.ID || v.VoiceTranscription.Model != instance.Model || v.VoiceTranscription.BaseURL != "" {
		t.Fatal("automatic connection did not use ordinary selection projection")
	}
	s = reopen(t, s)
	loadStore(t, s)
	reloaded := s.ConnectionCatalog()
	if !reflect.DeepEqual(reloaded.Entries, catalog.Entries) || reloaded.Selected[savedconnection.Voice] != c.ID {
		t.Fatal("automatic identity or selection changed after reopen")
	}
}
