package storage

import (
	"testing"

	"github.com/tnware/freehand-stt/internal/savedconnection"
	"go.tnw.sh/freehand/managedruntime"
	"go.tnw.sh/freehand/modelprofile"
)

func TestLlamaServesVoiceAndCleanupFromOneInstance(t *testing.T) {
	s := testStore(t)
	v := loadStore(t, s)
	v.ManagedRuntimes = []managedruntime.Instance{{ID: "llama", Name: "llama.cpp", Provider: managedruntime.LlamaCPP, Model: "voxtral-mini-realtime", CleanupModel: "s1-mini"}}
	if err := s.Save(v); err != nil {
		t.Fatal(err)
	}
	id := savedconnection.BuiltInID("llama")
	v = selectConnection(t, s, v, savedconnection.Voice, id)
	if !v.VoiceTranscription.Realtime || v.VoiceTranscription.ModelProfile != modelprofile.VoxtralRealtime {
		t.Fatal("live-only model was selected without its live mode")
	}
	v = selectConnection(t, s, v, savedconnection.Cleanup, id)
	if _, err := s.BeginConnectionChange(savedconnection.Change{Action: savedconnection.Select, Purpose: savedconnection.Transcription, ID: id}, v); err == nil {
		t.Fatal("live-only model offered to audio files")
	}
	s = reopen(t, s)
	v = loadStore(t, s)
	if v.ManagedRuntimes[0].CleanupModel != "s1-mini" || v.VoiceTranscription.Model != "voxtral-mini-realtime" || v.PostProcessing.Model != "s1-mini" {
		t.Fatal("one instance lost its separate voice or cleanup model")
	}

	// A completed model on the same instance leaves cleanup selected.
	v.ManagedRuntimes[0].Model = "qwen3-asr-0.6b"
	v = savedconnection.QualifyProjection(v, savedconnection.Voice, "llama")
	v.VoiceTranscription.Realtime = false
	if err := s.Save(v); err != nil {
		t.Fatal(err)
	}
	s = reopen(t, s)
	v = loadStore(t, s)
	if v.VoiceTranscription.ModelProfile != modelprofile.Qwen3ASR || v.PostProcessing.ManagedInstanceID != "llama" {
		t.Fatal("changing the voice model changed cleanup")
	}
}
