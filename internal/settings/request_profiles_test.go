package settings

import (
	"errors"
	"testing"

	"github.com/tnware/freehand-stt/internal/config"
	"go.tnw.sh/freehand/compatibility"
	"go.tnw.sh/freehand/managedruntime"
	"go.tnw.sh/freehand/modelprofile"
)

func TestSpeakerProfileCapturesOnlyFileCredentials(t *testing.T) {
	s, _, _, keys := transactionalService(false)
	s.cfg.ModelProfile = modelprofile.Nemotron35
	s.cfg.CompatibilityProfile = compatibility.NeMoSpeechV1
	s.cfg.BaseURL = "https://files.example/v1"
	s.cfg.AuthenticationMode = config.AuthenticationModeAPIKey
	s.cfg.Headers = map[string]string{"X-Route": "files"}
	s.cfg.PostProcessing.Enabled = true
	keys.value = "file-secret"
	var otherReads []string
	s.processKeys = &keyFake{log: &otherReads, getErr: errors.New("cleanup key locked")}
	s.voiceKeys = &keyFake{log: &otherReads, getErr: errors.New("voice key locked")}
	profile, err := RequestProfiles(s)(true)
	if err != nil {
		t.Fatal(err)
	}
	s.cfg.Headers["X-Route"] = "replacement"
	s.cfg.BaseURL = "https://replacement.example/v1"
	keys.value = "replacement-key"
	if len(otherReads) != 0 || profile.STTCredential != "file-secret" || profile.PostProcessingCredential != "" ||
		profile.Settings.Headers["X-Route"] != "files" || profile.Settings.BaseURL != "https://files.example/v1" ||
		profile.Settings.PostProcessing.Enabled || !s.current().PostProcessing.Enabled {
		t.Fatal("speaker request mixed profile snapshots, accessed other keys or changed saved cleanup intent")
	}
	if _, err := RequestProfiles(s).Capture(); err == nil || len(otherReads) != 1 {
		t.Fatal("the following plain file failed to use its ordinary cleanup settings")
	}
}

func TestManagedSpeakerProfileIsolatesManualTransport(t *testing.T) {
	s, reads, _, keys := transactionalService(false)
	i := testInstance()
	i.DiarizationModel = "sortformer"
	s.cfg.ManagedRuntimes = []managedruntime.Instance{i}
	s.cfg.ManagedInstanceID = i.ID
	s.cfg.Headers = map[string]string{"X-Private": "manual-only"}
	s.cfg.AuthenticationMode = config.AuthenticationModeAPIKey
	keys.getErr = errors.New("private store locked")
	s.cfg.PostProcessing.Enabled = true
	s.cfg.PostProcessing.ManagedInstanceID = "unavailable-cleanup"
	WithManagedRuntimes(func(instance managedruntime.Instance, role compatibility.Role) (managedruntime.ResolvedEndpoint, error) {
		if instance != i || role != compatibility.Transcription {
			t.Fatal("speaker file attempted to resolve a separate runtime or companion endpoint")
		}
		return readyManagedEndpoint(instance, role)
	}, nil)(s)
	p, err := RequestProfiles(s)(true)
	if err != nil {
		t.Fatal(err)
	}
	if len(*reads) != 0 || p.STTCredential != "" || len(p.Settings.Headers) != 0 ||
		p.Settings.AuthenticationMode != config.AuthenticationModeNone || p.PostProcessingUnavailable != nil ||
		p.Settings.BaseURL != "http://127.0.0.1:43210/v1" || p.Settings.ManagedRuntimes[0].DiarizationModel != "sortformer" {
		t.Fatal("managed request leaked manual credentials or lost the companion selection")
	}
}
