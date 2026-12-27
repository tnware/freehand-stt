package storage

import (
	"testing"

	"github.com/tnware/freehand-stt/internal/savedconnection"
	"go.tnw.sh/freehand/managedruntime"
)

func TestManagedSpeakerModelSelectionRoundTrip(t *testing.T) {
	s := testStore(t)
	v := loadStore(t, s)
	instance := managedruntime.Instance{
		ID: "local", Name: "NeMo", Provider: managedruntime.NeMoSpeechCPP,
		Model: "nemotron-3.5", SpeechModel: "magpie-tts", AutoStart: true,
	}
	v.ManagedRuntimes = []managedruntime.Instance{instance}
	if err := s.Save(v); err != nil {
		t.Fatal(err)
	}
	id := savedconnection.BuiltInID(instance.ID)
	v = selectConnection(t, s, v, savedconnection.Transcription, id)
	v = selectConnection(t, s, v, savedconnection.Voice, id)
	v = selectConnection(t, s, v, savedconnection.Speech, id)
	for _, selection := range []string{"sortformer", "nemotron-3-diarization", ""} {
		instance.DiarizationModel = selection
		v.ManagedRuntimes[0] = instance
		if err := s.SaveManagedInventory(v); err != nil {
			t.Fatal(err)
		}
		s = reopen(t, s)
		v = loadStore(t, s)
		if len(v.ManagedRuntimes) != 1 || v.ManagedRuntimes[0] != instance {
			t.Fatalf("saved model configuration changed after reload: %+v", v.ManagedRuntimes)
		}
		if v.Model != instance.Model || v.VoiceTranscription.Model != instance.Model ||
			v.TextToSpeech.Model != instance.SpeechModel {
			t.Fatal("speaker setup replaced a workflow's model")
		}
		for _, purpose := range []savedconnection.Purpose{
			savedconnection.Voice, savedconnection.Transcription, savedconnection.Speech,
		} {
			if s.ConnectionCatalog().Selected[purpose] != id {
				t.Fatalf("speaker setup changed the %s connection", purpose)
			}
		}
	}
}

func TestManagedSpeakerModelDatabaseConstraints(t *testing.T) {
	s := testStore(t)
	v := loadStore(t, s)
	v.ManagedRuntimes = []managedruntime.Instance{{
		ID: "local", Name: "Whisper", Provider: managedruntime.WhisperCPP, Model: "base",
	}}
	if err := s.Save(v); err != nil {
		t.Fatal(err)
	}
	if _, err := s.db.ExecContext(t.Context(), "UPDATE managed_runtime_instances SET diarization_model='sortformer'"); err == nil {
		t.Fatal("database accepted a speaker model on an incompatible engine")
	}
}
