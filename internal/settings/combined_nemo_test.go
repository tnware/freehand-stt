package settings

import (
	"errors"
	"testing"

	"github.com/tnware/freehand-stt/internal/savedconnection"
	"go.tnw.sh/freehand/compatibility"
	"go.tnw.sh/freehand/managedruntime"
)

func TestCombinedNeMoCapturesRoleSpecificEndpoint(t *testing.T) {
	s, _, _, keys := transactionalService(false)
	i := testInstance()
	i.SpeechModel = "magpie-tts"
	s.cfg.ManagedRuntimes = []managedruntime.Instance{i}
	for _, purpose := range []savedconnection.Purpose{savedconnection.Voice, savedconnection.Speech} {
		s.cfg = savedconnection.Apply(s.cfg, purpose, savedconnection.Details{ManagedInstanceID: i.ID})
	}
	s.cfg.TextToSpeech.Enabled = true
	s.cfg.TextToSpeech.Voice = "John"
	s.cfg.TextToSpeech.Options.Language = "fr-FR"
	s.ttsKeys = keys
	keys.getErr = errors.New("manual credential unavailable")
	WithManagedRuntimes(func(instance managedruntime.Instance, role compatibility.Role) (managedruntime.ResolvedEndpoint, error) {
		ep, err := readyManagedEndpoint(instance, role)
		ep.Model = "loaded-" + ep.CatalogModel
		return ep, err
	}, nil)(s)
	speech, err := TextToSpeechProfiles(s).Capture()
	if err != nil {
		t.Fatal(err)
	}
	voice, err := DictationProfiles(s).Capture()
	if err != nil {
		t.Fatal(err)
	}
	if speech.Settings.Model != "loaded-magpie-tts" || voice.Settings.Model != "loaded-nemotron-3.5" || speech.Settings.BaseURL != voice.Settings.BaseURL || speech.Credential != "" || voice.STTCredential != "" {
		t.Fatal("combined runtime mixed task identities or manual credentials")
	}
	request, err := speech.SpeechRequest("fixture")
	if err != nil || request.Model != speech.Settings.Model || request.Voice != "John" || request.Options.Language != "fr-FR" ||
		request.Endpoint.BaseURL != speech.Settings.BaseURL || request.Endpoint.APIKey != "" || !request.Endpoint.AllowInsecureHTTP {
		t.Fatal("managed playback lost its captured endpoint or options", err)
	}
	if speech.Settings.Voice != "John" || s.current().TextToSpeech.Voice != "John" {
		t.Fatal("playback changed the selected voice")
	}
	if s.current().TextToSpeech.BaseURL != "" || s.current().TextToSpeech.Model != "magpie-tts" {
		t.Fatal("request capture persisted the live endpoint")
	}
	WithManagedRuntimes(func(i managedruntime.Instance, role compatibility.Role) (managedruntime.ResolvedEndpoint, error) {
		ep, err := readyManagedEndpoint(i, role)
		ep.CatalogModel = i.Model
		return ep, err
	}, nil)(s)
	if _, err := TextToSpeechProfiles(s).Capture(); !errors.Is(err, ErrManagedUnavailable) {
		t.Fatal("speech accepted the ASR catalog identity")
	}
}
