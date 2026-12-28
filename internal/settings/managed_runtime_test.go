package settings

import (
	"errors"
	"reflect"
	"testing"

	"github.com/tnware/freehand-stt/internal/config"
	"go.tnw.sh/freehand/compatibility"
	"go.tnw.sh/freehand/managedruntime"
)

func testInstance() managedruntime.Instance {
	return managedruntime.Instance{ID: "speech", Name: "Local speech", Provider: managedruntime.NeMoSpeechCPP, Model: "nemotron-3.5"}
}
func readyManagedEndpoint(i managedruntime.Instance, role compatibility.Role) (managedruntime.ResolvedEndpoint, error) {
	c, err := managedruntime.QualifyInstance(i, role)
	return managedruntime.ResolvedEndpoint{InstanceID: i.ID, Provider: i.Provider, CatalogModel: i.ModelForRole(role), Generation: 1, BaseURL: "http://127.0.0.1:43210/v1", Model: "served-model", Contract: c}, err
}
func TestManagedFilesDoNotOverrideManualVoice(t *testing.T) {
	s, _, _, keys := transactionalService(false)
	i := testInstance()
	s.cfg.ManagedRuntimes = []managedruntime.Instance{i}
	s.cfg.ManagedInstanceID = i.ID
	s.cfg.VoiceTranscription.BaseURL = "https://voice.example.test/v1"
	s.cfg.VoiceTranscription.Model = "manual-voice"
	s.cfg.VoiceTranscription.AuthenticationMode = config.AuthenticationModeAPIKey
	s.voiceKeys = keys
	WithManagedRuntimes(func(managedruntime.Instance, compatibility.Role) (managedruntime.ResolvedEndpoint, error) {
		return managedruntime.ResolvedEndpoint{}, errors.New("stopped")
	}, nil)(s)
	p, err := DictationProfiles(s).Capture()
	if err != nil {
		t.Fatal(err)
	}
	if p.Settings.BaseURL != s.cfg.VoiceTranscription.BaseURL || p.STTCredential != "old-secret" {
		t.Fatal("manual Voice was replaced")
	}
	if _, err := RequestProfiles(s).Capture(); !errors.Is(err, ErrManagedUnavailable) {
		t.Fatalf("stopped files admitted: %v", err)
	}
	effective := CurrentSource(s).Current()
	if effective.BaseURL != "" || !reflect.DeepEqual(effective.VoiceTranscription, s.cfg.VoiceTranscription) {
		t.Fatal("failure damaged unrelated Voice")
	}
}

func TestManagedVoiceAdmitsResolvedTransportWithoutPersistingIt(t *testing.T) {
	for _, realtime := range []bool{false, true} {
		s, log, _, keys := transactionalService(false)
		i := testInstance()
		endpoint, err := readyManagedEndpoint(i, compatibility.Transcription)
		if err != nil {
			t.Fatal(err)
		}
		s.cfg.ManagedRuntimes = []managedruntime.Instance{i}
		voice := config.DefaultVoiceTranscription()
		voice.ManagedInstanceID, voice.Model = i.ID, i.Model
		voice.ModelProfile = endpoint.Contract.ModelProfile
		voice.CompatibilityProfile = endpoint.Contract.CompatibilityProfile
		voice.Realtime = realtime
		s.cfg.VoiceTranscription = voice
		s.voiceKeys = keys
		keys.getErr = errors.New("locked")
		WithManagedRuntimes(readyManagedEndpoint, nil)(s)
		if err := config.ValidateVoiceRecording(CurrentSource(s).Current().VoiceTranscription); err != nil {
			t.Fatalf("managed recording admission (realtime=%v): %v", realtime, err)
		}
		profile, err := DictationProfiles(s).Capture()
		if err != nil {
			t.Fatalf("managed request capture (realtime=%v): %v", realtime, err)
		}
		if profile.Settings.BaseURL != endpoint.BaseURL || profile.Settings.Model != endpoint.Model || profile.STTCredential != "" || len(*log) != 0 {
			t.Fatal("managed capture did not retain its credential-free resolved endpoint")
		}
		if realtime != (profile.ManagedRealtime != nil) || realtime && profile.ManagedRealtime.Contract.Role != compatibility.Realtime {
			t.Fatal("recording captured the wrong managed endpoint")
		}
		if !reflect.DeepEqual(s.current().VoiceTranscription, voice) {
			t.Fatal("request resolution changed saved Voice settings")
		}
		WithManagedRuntimes(func(i managedruntime.Instance, role compatibility.Role) (managedruntime.ResolvedEndpoint, error) {
			ep, err := readyManagedEndpoint(i, role)
			ep.Contract.Behavior.Capabilities.Realtime = false
			return ep, err
		}, nil)(s)
		_, err = DictationProfiles(s).Capture()
		if realtime && !errors.Is(err, ErrManagedUnavailable) || !realtime && err != nil {
			t.Fatalf("wrong admission without live audio support (realtime=%v): %v", realtime, err)
		}
		if err := config.ValidateVoiceTranscription(profile.Settings.VoiceTranscription); err == nil {
			t.Fatal("resolved transport was accepted as persistable settings")
		}
	}
}
