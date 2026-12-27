package config

import (
	"go.tnw.sh/freehand/compatibility"
	"go.tnw.sh/freehand/modelprofile"
	"go.tnw.sh/freehand/speechlanguage"
)

// validateStoredTranscription preserves bounded task preferences across a
// managed model change. Executable request admission separately checks that the
// selected model supports those preferences before making an inference request.
func validateStoredTranscription(id modelprofile.ID, backend compatibility.ID, language string, options compatibility.TranscriptionOptions) error {
	if _, err := modelprofile.Resolve(id, backend, compatibility.Transcription); err != nil {
		return err
	}
	return validateTranscriptionPreferences(id, backend, language, options)
}

func validateTranscriptionPreferences(_ modelprofile.ID, _ compatibility.ID, language string, options compatibility.TranscriptionOptions) error {
	if err := options.NeMo.Validate(); err != nil {
		return err
	}
	if err := speechlanguage.Validate(language); err != nil {
		return err
	}
	if err := compatibility.ValidateTranscriptionFields(options); err != nil {
		return err
	}
	return modelprofile.ValidateNemotronOptions(modelprofile.NemotronOptions{Vocabulary: options.Vocabulary, Boost: options.VocabularyBoost})
}
