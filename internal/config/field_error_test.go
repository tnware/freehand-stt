package config

import (
	"encoding/json"
	"errors"
	"reflect"
	"strings"
	"testing"
)

func assertFieldError(t *testing.T, err error, field string) {
	t.Helper()
	if err == nil {
		t.Fatal("invalid settings accepted")
	}
	var classified *FieldError
	if !errors.As(err, &classified) {
		t.Fatalf("error %T is not a FieldError: %v", err, err)
	}
	if classified.Field != field || classified.Message == "" || err.Error() != classified.Message {
		t.Fatalf("error = %#v, want field %q with a message", classified, field)
	}
	if errors.Unwrap(err) == nil {
		t.Fatal("original validation cause was lost")
	}
	data, marshalErr := json.Marshal(&err)
	if marshalErr != nil {
		t.Fatal(marshalErr)
	}
	var got map[string]any
	if err := json.Unmarshal(data, &got); err != nil {
		t.Fatal(err)
	}
	want := map[string]any{"kind": "settings_validation", "field": field, "message": classified.Message}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("unsafe error JSON = %s", data)
	}
}

func TestValidateDirectFieldErrors(t *testing.T) {
	for _, tc := range []struct {
		field  string
		mutate func(*Settings)
	}{
		{"transcriptionTimeoutSeconds", func(s *Settings) { s.TranscriptionTimeoutSeconds = 9 }},
		{"fileTranscriptionTimeoutSeconds", func(s *Settings) { s.FileTranscriptionTimeoutSeconds = 86401 }},
		{"postProcessing.timeoutSeconds", func(s *Settings) { s.PostProcessing.TimeoutSeconds = 0 }},
		{"appearanceMode", func(s *Settings) { s.AppearanceMode = "rejected-value" }},
		{"vadMode", func(s *Settings) { s.VADMode = "rejected-value" }},
		{"vadActivitySilenceMilliseconds", func(s *Settings) { s.VADActivitySilenceMS = 99 }},
		{"speechPaddingMilliseconds", func(s *Settings) { s.SpeechPaddingMS = -1 }},
		{"autoStopSilenceMilliseconds", func(s *Settings) { s.AutoStopSilenceMS = 10001 }},
		{"autoStopMinimumSpeechMilliseconds", func(s *Settings) { s.AutoStopMinimumSpeechMS = 99 }},
		{"autoStopSilenceMilliseconds", func(s *Settings) { s.AutoStopEnabled = true; s.AutoStopSilenceMS = 500; s.VADActivitySilenceMS = 600 }},
		{"vadEnabled", func(s *Settings) { s.VADEnabled = false; s.SilenceTrimming = true }},
		{"segmentSeconds", func(s *Settings) { s.SegmentSeconds = 14 }},
		{"segmentSilenceMilliseconds", func(s *Settings) { s.SegmentSilenceMS = 3001 }},
		{"microphoneID", func(s *Settings) { s.MicrophoneID = strings.Repeat("x", 1025) }},
	} {
		t.Run(tc.field, func(t *testing.T) {
			s := Default()
			tc.mutate(&s)
			assertFieldError(t, Validate(s), tc.field)
		})
	}
}

func TestValidateNestedFieldErrors(t *testing.T) {
	for _, tc := range []struct {
		name, field string
		mutate      func(*Settings)
	}{
		{"transcription compatibility", "compatibilityProfile", func(s *Settings) { s.CompatibilityProfile = "rejected-value" }},
		{"cleanup compatibility", "postProcessing.compatibilityProfile", func(s *Settings) { s.PostProcessing.CompatibilityProfile = "rejected-value" }},
		{"speech compatibility", "textToSpeech.compatibilityProfile", func(s *Settings) { s.TextToSpeech.CompatibilityProfile = "rejected-value" }},
		{"connection", "baseURL", func(s *Settings) { s.BaseURL = "https://user:rejected-secret@example.test/?token=rejected-value" }},
		{"headers", "baseURL", func(s *Settings) { s.Headers = map[string]string{"rejected-secret-token": "rejected-value"} }},
		{"transcription profile", "modelProfile", func(s *Settings) { s.ModelProfile = "rejected-value" }},
		{"language", "language", func(s *Settings) { s.Language = "rejected-value\n" }},
		{"overlay", "overlayEnabled", func(s *Settings) { s.OverlaySizePercent = 0 }},
		{"shortcuts", "toggleShortcut", func(s *Settings) { s.ShowShortcut = s.ToggleShortcut }},
		{"cleanup profile", "postProcessing.preset", func(s *Settings) { s.PostProcessing.Preset = "rejected-value" }},
		{"cleanup connection", "postProcessing.baseURL", func(s *Settings) { s.PostProcessing.Enabled = true }},
		{"cleanup HTTP", "postProcessing.baseURL", func(s *Settings) {
			s.PostProcessing.Enabled = true
			s.PostProcessing.BaseURL = "http://example.test"
			s.PostProcessing.Model = "cleanup"
		}},
		{"cleanup styling", "postProcessing.styling", func(s *Settings) {
			s.PostProcessing.Enabled = true
			s.PostProcessing.BaseURL = "https://example.test"
			s.PostProcessing.Model = "cleanup"
			s.PostProcessing.Preset = PostProcessingPresetS1Mini
			s.PostProcessing.Styling = "rejected-value"
		}},
		{"speech profile", "textToSpeech.modelProfile", func(s *Settings) { s.TextToSpeech.ModelProfile = "rejected-value" }},
		{"speech timeout", "textToSpeech.timeoutSeconds", func(s *Settings) { s.TextToSpeech.TimeoutSeconds = 9 }},
		{"speech voice", "textToSpeech.voice", func(s *Settings) { s.TextToSpeech.Enabled = true }},
		{"speech speed dormant", "textToSpeech.speed", func(s *Settings) { s.TextToSpeech.Speed = 4.1 }},
		{"speech connection", "textToSpeech.baseURL", func(s *Settings) { s.TextToSpeech.Enabled = true; s.TextToSpeech.Voice = "alloy" }},
		{"speech speed configured", "textToSpeech.speed", func(s *Settings) { s.TextToSpeech.BaseURL = "https://example.test"; s.TextToSpeech.Speed = 0 }},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := Default()
			tc.mutate(&s)
			err := Validate(s)
			assertFieldError(t, err, tc.field)
			data, _ := json.Marshal(&err)
			if strings.Contains(string(data), "rejected-") {
				t.Fatalf("rejected value leaked: %s", data)
			}
		})
	}
}

func TestValidateCleanupFieldErrors(t *testing.T) {
	for _, tc := range []struct {
		name, field string
		mutate      func(*PostProcessingSettings)
	}{
		{"model", "postProcessing.model", func(s *PostProcessingSettings) { s.Model = "" }},
		{"instruction required", "postProcessing.systemPrompt", func(s *PostProcessingSettings) { s.SystemPrompt = "" }},
		{"instruction size", "postProcessing.systemPrompt", func(s *PostProcessingSettings) { s.SystemPrompt = strings.Repeat("x", 8193) }},
		{"controls size", "postProcessing", func(s *PostProcessingSettings) { s.Styling = strings.Repeat("x", 33) }},
		{"structure", "postProcessing.structure", func(s *PostProcessingSettings) { s.Preset = PostProcessingPresetS1Mini; s.Structure = "rejected-value" }},
		{"context", "postProcessing.context", func(s *PostProcessingSettings) { s.Preset = PostProcessingPresetS1Mini; s.Context = "rejected-value" }},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := Default()
			s.PostProcessing.Enabled = true
			s.PostProcessing.BaseURL = "https://example.test"
			s.PostProcessing.Model = "cleanup"
			tc.mutate(&s.PostProcessing)
			assertFieldError(t, Validate(s), tc.field)
		})
	}
}

func TestValidateRecordingLimitErrorJSON(t *testing.T) {
	for _, tc := range []struct {
		name      string
		splitting bool
		limit     int
	}{
		{"single request", false, 263},
		{"split requests", true, 3601},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := Default()
			s.SilenceSplitting = tc.splitting
			s.MaxDurationSeconds = tc.limit
			assertFieldError(t, Validate(s), "maxDurationSeconds")
			s.MaxDurationSeconds--
			if err := Validate(s); err != nil {
				t.Fatalf("the longest allowed recording was rejected: %v", err)
			}
		})
	}
}
