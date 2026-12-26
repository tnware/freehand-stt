package settings

import (
	"github.com/tnware/freehand-stt/internal/config"
	"go.tnw.sh/freehand/compatibility"
	"go.tnw.sh/freehand/modelprofile"
)

// ModelProfileCatalog arranges library contracts for Freehand's independently
// configured workflows. The JSON shape remains the settings renderer contract.
type ModelProfileCatalog struct {
	VoiceTranscription []modelprofile.Profile `json:"voiceTranscription"`
	Realtime           []modelprofile.Profile `json:"realtime"`
	Transcription      []modelprofile.Profile `json:"transcription"`
	PostProcessing     []modelprofile.Profile `json:"postProcessing"`
	Speech             []modelprofile.Profile `json:"speech"`
}

func modelCatalog(v config.Settings) ModelProfileCatalog {
	return ModelProfileCatalog{
		VoiceTranscription: modelprofile.Profiles(v.VoiceTranscription.CompatibilityProfile, compatibility.Transcription),
		Realtime:           append(modelprofile.Profiles(compatibility.NeMoSpeechV1, compatibility.Realtime), modelprofile.Profiles(compatibility.VLLM, compatibility.Realtime)...),
		Transcription:      modelprofile.Profiles(v.CompatibilityProfile, compatibility.Transcription),
		PostProcessing:     modelprofile.Profiles(v.PostProcessing.CompatibilityProfile, compatibility.PostProcessing),
		Speech:             modelprofile.Profiles(v.TextToSpeech.CompatibilityProfile, compatibility.Speech),
	}
}
