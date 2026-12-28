package config

import (
	"testing"

	"go.tnw.sh/freehand/compatibility"
	"go.tnw.sh/freehand/modelprofile"
)

func TestRealtimeRequiresBackendAndExplicitModelProfile(t *testing.T) {
	v := DefaultVoiceTranscription()
	v.BaseURL = "https://voice.example.test/v1"
	v.Model = "arbitrary-alias"
	v.Realtime = true
	if ValidateVoiceTranscription(v) == nil || VoiceRealtime(v, true) {
		t.Fatal("generic unexpectedly supports realtime")
	}
	v.CompatibilityProfile = compatibility.NeMoSpeechV1
	if ValidateVoiceTranscription(v) == nil || VoiceRealtime(v, true) {
		t.Fatal("backend inferred a model profile")
	}
	v.ModelProfile = modelprofile.Nemotron35
	if err := ValidateVoiceTranscription(v); err != nil {
		t.Fatal(err)
	}
	if !VoiceRealtime(v, true) || VoiceRealtime(v, false) {
		t.Fatal("qualified pair is unavailable")
	}
	v.Realtime = false
	if err := ValidateVoiceRecording(v); err != nil {
		t.Fatal("same selection cannot use completed transcription", err)
	}
	v.CompatibilityProfile = compatibility.Generic
	if ValidateVoiceTranscription(v) == nil {
		t.Fatal("specialized profile accepted on wrong backend")
	}
}

func TestLiveOnlyModelIsRecordableOnlyInRealtime(t *testing.T) {
	v := DefaultVoiceTranscription()
	v.BaseURL, v.Model = "https://voice.example.test/v1", "voxtral"
	v.CompatibilityProfile, v.ModelProfile = compatibility.LlamaCPP, modelprofile.VoxtralRealtime
	v.TranscriptionOptions.Prompt = "kept for another model"
	if ValidateVoiceTranscription(v) == nil || ValidateVoiceRecording(v) == nil {
		t.Fatal("live-only model accepted without its live mode")
	}
	v.Realtime = VoiceRealtime(v, false)
	if err := ValidateVoiceTranscription(v); err != nil {
		t.Fatal(err)
	}
	if err := ValidateVoiceRecording(v); err != nil {
		t.Fatal(err)
	}
	limit := func(seconds int) int {
		return RecordingLimit(Settings{VoiceTranscription: v, MaxDurationSeconds: seconds})
	}
	if limit(3600) != 600 || limit(60) != 60 {
		t.Fatal("live recording can outlast the model's context")
	}
	v.CompatibilityProfile = compatibility.VLLM
	if limit(3600) != 3600 {
		t.Fatal("limit applied to another server")
	}
}
