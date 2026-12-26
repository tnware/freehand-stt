package config

import (
	"testing"

	"go.tnw.sh/freehand/compatibility"
	"go.tnw.sh/freehand/modelprofile"
)

func TestStoredTranscriptionRetainsPreferencesWithoutAdmittingExecution(t *testing.T) {
	options := compatibility.TranscriptionOptions{Hotwords: "retained vocabulary"}
	if err := validateStoredTranscription(modelprofile.Generic, compatibility.Generic, "auto", options); err != nil {
		t.Fatalf("stored bounded preference was rejected: %v", err)
	}
	if err := modelprofile.ValidateTranscription(modelprofile.Generic, compatibility.Generic, "auto", options); err == nil {
		t.Fatal("stored preference bypassed execution capability admission")
	}
}

func TestStoredTranscriptionRejectsInvalidNeMoControls(t *testing.T) {
	for _, profile := range []modelprofile.ID{modelprofile.Nemotron35, modelprofile.ParakeetTDT} {
		for _, delay := range []int{-1, 1, 99, 10001} {
			options := compatibility.TranscriptionOptions{NeMo: compatibility.NeMoOptions{EndpointingMilliseconds: delay}}
			if err := validateStoredTranscription(profile, compatibility.NeMoSpeechV1, "auto", options); err == nil {
				t.Errorf("stored %s accepted invalid endpointing delay %d", profile, delay)
			}
		}
	}
}
