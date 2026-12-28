package settings

import (
	"slices"

	"github.com/tnware/freehand-stt/internal/config"
	"github.com/tnware/freehand-stt/internal/savedconnection"
	"go.tnw.sh/freehand/compatibility"
	"go.tnw.sh/freehand/modelprofile"
)

// ModelProfileCatalog arranges library contracts for Freehand's independently
// configured workflows. The JSON shape remains the settings renderer contract.
type ModelProfileCatalog struct {
	VoiceTranscription []modelprofile.Profile `json:"voiceTranscription"`
	// VoiceLiveOnly lists the voice profiles without a completed mode.
	VoiceLiveOnly  []modelprofile.ID      `json:"voiceLiveOnly"`
	Realtime       []modelprofile.Profile `json:"realtime"`
	Transcription  []modelprofile.Profile `json:"transcription"`
	PostProcessing []modelprofile.Profile `json:"postProcessing"`
	Speech         []modelprofile.Profile `json:"speech"`
}

// voiceProfiles adds the models that only work live on this backend.
func voiceProfiles(backend compatibility.ID) ([]modelprofile.Profile, []modelprofile.ID) {
	profiles, liveOnly := modelprofile.Profiles(backend, compatibility.Transcription), []modelprofile.ID{}
	for _, live := range modelprofile.Profiles(backend, compatibility.Realtime) {
		if !slices.ContainsFunc(profiles, func(p modelprofile.Profile) bool { return p.ID == live.ID }) {
			profiles, liveOnly = append(profiles, live), append(liveOnly, live.ID)
		}
	}
	return profiles, liveOnly
}

func modelCatalog(v config.Settings) ModelProfileCatalog {
	voice, liveOnly := voiceProfiles(v.VoiceTranscription.CompatibilityProfile)
	return ModelProfileCatalog{
		VoiceTranscription: voice, VoiceLiveOnly: liveOnly,
		Realtime:       slices.Concat(modelprofile.Profiles(compatibility.NeMoSpeechV1, compatibility.Realtime), modelprofile.Profiles(compatibility.VLLM, compatibility.Realtime), modelprofile.Profiles(compatibility.LlamaCPP, compatibility.Realtime)),
		Transcription:  modelprofile.Profiles(v.CompatibilityProfile, compatibility.Transcription),
		PostProcessing: modelprofile.Profiles(v.PostProcessing.CompatibilityProfile, compatibility.PostProcessing),
		Speech:         modelprofile.Profiles(v.TextToSpeech.CompatibilityProfile, compatibility.Speech),
	}
}

// ModelProfilesFor lists the models Freehand knows on one kind of server, so a
// server can be set up before it is saved.
func (s *Service) ModelProfilesFor(backend compatibility.ID, purpose savedconnection.Purpose) []modelprofile.Profile {
	switch purpose {
	case savedconnection.Voice:
		profiles, _ := voiceProfiles(backend)
		return profiles
	case savedconnection.Cleanup:
		return modelprofile.Profiles(backend, compatibility.PostProcessing)
	case savedconnection.Speech:
		return modelprofile.Profiles(backend, compatibility.Speech)
	default:
		return modelprofile.Profiles(backend, compatibility.Transcription)
	}
}
