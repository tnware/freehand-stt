package modelsettings

import (
	"slices"

	"github.com/tnware/freehand-stt/internal/config"
	"github.com/tnware/freehand-stt/internal/savedconnection"
	"go.tnw.sh/freehand/compatibility"
	"go.tnw.sh/freehand/modelprofile"
	"go.tnw.sh/freehand/speechlanguage"
)

// FitLanguage gives a feature that moved to another model a language that model
// takes, as choosing its type by hand does. Otherwise the move is refused for a
// setting the user did not touch.
func FitLanguage(v config.Settings, p savedconnection.Purpose) config.Settings {
	switch p {
	case savedconnection.Voice:
		s := &v.VoiceTranscription
		s.Language = fitLanguage(s.ModelProfile, s.CompatibilityProfile, s.Language)
	case savedconnection.Transcription:
		v.Language = fitLanguage(v.ModelProfile, v.CompatibilityProfile, v.Language)
	}
	return v
}

func fitLanguage(id modelprofile.ID, backend compatibility.ID, language string) string {
	id = modelprofile.Effective(id)
	for _, role := range []compatibility.Role{compatibility.Transcription, compatibility.Realtime} {
		for _, profile := range modelprofile.Profiles(backend, role) {
			if profile.ID != id || len(profile.Languages) == 0 {
				continue
			}
			if slices.ContainsFunc(profile.Languages, func(o speechlanguage.Option) bool { return o.Code == language }) {
				return language
			}
			return profile.Languages[0].Code
		}
	}
	return language
}
