package config

import (
	"errors"
	"fmt"
	"math"
	"strings"
	"unicode"
	"unicode/utf8"

	"go.tnw.sh/freehand/compatibility"
	"go.tnw.sh/freehand/modelprofile"
)

// VocabularySettings belongs to the user's task, independently of models.
type VocabularySettings struct {
	Terms string  `json:"terms"`
	Voice bool    `json:"voice"`
	Files bool    `json:"files"`
	Boost float64 `json:"boost"`
}

func ValidateVocabulary(v VocabularySettings) error {
	if !utf8.ValidString(v.Terms) || len(v.Terms) > 16384 {
		return errors.New("vocabulary must be at most 16,384 UTF-8 bytes")
	}
	for _, r := range v.Terms {
		if unicode.IsControl(r) && r != '\n' && r != '\r' && r != '\t' {
			return errors.New("vocabulary cannot contain control characters")
		}
	}
	if math.IsNaN(v.Boost) || math.IsInf(v.Boost, 0) || v.Boost < 0 || v.Boost > 5 {
		return errors.New("vocabulary strength must be between 0 and 5")
	}
	return nil
}

// VocabularyTerms preserves phrase boundaries and removes exact duplicates.
func VocabularyTerms(text string) string {
	seen := map[string]bool{}
	var phrases []string
	for _, line := range strings.Split(text, "\n") {
		line = strings.TrimSpace(line)
		if line != "" && !seen[line] {
			phrases = append(phrases, line)
			seen[line] = true
		}
	}
	return strings.Join(phrases, "\n")
}

// VocabularyUse says what the saved list is worth to the models in use.
type VocabularyUse struct {
	Phrases int  `json:"phrases"`
	Voice   bool `json:"voice"` // The Voice model can use a list.
	Files   bool `json:"files"` // The audio-file model can use a list.
}

func VocabularyUseFor(v Settings) VocabularyUse {
	use := VocabularyUse{
		Voice: modelprofile.VocabularyMode(v.VoiceTranscription.ModelProfile, v.VoiceTranscription.CompatibilityProfile, v.VoiceTranscription.Realtime) != "",
		Files: modelprofile.VocabularyMode(v.ModelProfile, v.CompatibilityProfile, false) != "",
	}
	if terms := VocabularyTerms(v.Vocabulary.Terms); terms != "" {
		use.Phrases = strings.Count(terms, "\n") + 1
	}
	return use
}

type VocabularySelection struct {
	Backend      compatibility.ID `json:"backend"`
	ModelProfile modelprofile.ID  `json:"modelProfile"`
	Realtime     bool             `json:"realtime"`
	Context      string           `json:"context"`
}
type VocabularyPreviewRequest struct {
	Vocabulary VocabularySettings  `json:"vocabulary"`
	Voice      VocabularySelection `json:"voice"`
	Files      VocabularySelection `json:"files"`
}
type VocabularySupport struct {
	Mode    string `json:"mode"`
	Problem string `json:"problem"`
}

// VocabularyLineIssue identifies source lines without returning phrase contents.
type VocabularyLineIssue struct {
	Line         int    `json:"line"`
	DuplicateOf  int    `json:"duplicateOf"`
	VoiceProblem string `json:"voiceProblem"`
	FilesProblem string `json:"filesProblem"`
}

type VocabularyPreview struct {
	PhraseCount    int                   `json:"phraseCount"`
	DuplicateCount int                   `json:"duplicateCount"`
	Issues         []VocabularyLineIssue `json:"issues"`
	Voice          VocabularySupport     `json:"voice"`
	Files          VocabularySupport     `json:"files"`
}

func PreviewVocabulary(v VocabularySettings, s VocabularySelection) VocabularySupport {
	mode := modelprofile.VocabularyMode(s.ModelProfile, s.Backend, s.Realtime)
	result := VocabularySupport{Mode: mode}
	if mode == "" {
		result.Problem = "This model and backend do not support vocabulary hints."
		return result
	}
	if err := ValidateVocabulary(v); err != nil {
		result.Problem = err.Error()
		return result
	}
	terms := VocabularyTerms(v.Terms)
	switch mode {
	case "speech-contexts":
		if err := modelprofile.ValidateNemotron("auto", modelprofile.NemotronOptions{Vocabulary: terms, Boost: v.Boost}); err != nil {
			result.Problem = err.Error()
		}
	case "hotwords":
		if len(terms) > compatibility.MaxTranscriptionHotwordsBytes {
			result.Problem = "This backend accepts at most 2,048 UTF-8 bytes of vocabulary."
		}
	case "prompt":
		if len(vocabularyPrompt(s.Context, terms)) > compatibility.MaxTranscriptionPromptBytes {
			result.Problem = "Context and vocabulary together must fit within 8,192 UTF-8 bytes."
		}
	}
	return result
}

// InspectVocabulary gives the editor the same normalized phrase accounting used
// by request admission. Oversized or invalid drafts stop before line analysis.
func InspectVocabulary(request VocabularyPreviewRequest) VocabularyPreview {
	v := request.Vocabulary
	result := VocabularyPreview{
		Voice: PreviewVocabulary(v, request.Voice), Files: PreviewVocabulary(v, request.Files),
		Issues: []VocabularyLineIssue{},
	}
	if ValidateVocabulary(v) != nil {
		return result
	}
	seen := map[string]int{}
	total := 0
	for index, raw := range strings.Split(v.Terms, "\n") {
		phrase := strings.TrimSpace(raw)
		if phrase == "" {
			continue
		}
		line := index + 1
		issue := VocabularyLineIssue{Line: line}
		if first, ok := seen[phrase]; ok {
			result.DuplicateCount++
			issue.DuplicateOf = first
		} else {
			seen[phrase] = line
			result.PhraseCount++
			if result.PhraseCount > 1 {
				total++
			}
			total += len(phrase)
			issue.VoiceProblem = vocabularyLineProblem(result.Voice.Mode, request.Voice.Context, phrase, result.PhraseCount, total)
			issue.FilesProblem = vocabularyLineProblem(result.Files.Mode, request.Files.Context, phrase, result.PhraseCount, total)
		}
		if issue.DuplicateOf != 0 || issue.VoiceProblem != "" || issue.FilesProblem != "" {
			result.Issues = append(result.Issues, issue)
		}
	}
	return result
}

func vocabularyLineProblem(mode, context, phrase string, count, total int) string {
	var problems []string
	switch mode {
	case "speech-contexts":
		if len(phrase) > modelprofile.NemotronPhraseBytes {
			problems = append(problems, fmt.Sprintf("Phrase is %d bytes; maximum %d", len(phrase), modelprofile.NemotronPhraseBytes))
		}
		if count > modelprofile.NemotronPhraseCount {
			problems = append(problems, fmt.Sprintf("Beyond the %d-phrase limit", modelprofile.NemotronPhraseCount))
		}
		if total > modelprofile.NemotronVocabularyBytes {
			problems = append(problems, fmt.Sprintf("Exceeds the %d-byte vocabulary budget", modelprofile.NemotronVocabularyBytes))
		}
		for _, r := range phrase {
			if unicode.IsControl(r) {
				problems = append(problems, "Remove control characters from this phrase")
				break
			}
		}
	case "hotwords":
		if total > compatibility.MaxTranscriptionHotwordsBytes {
			problems = append(problems, "Exceeds the 2,048-byte vocabulary budget")
		}
	case "prompt":
		used := total
		if strings.TrimSpace(context) != "" {
			used += len(context) + 2
		}
		if used > compatibility.MaxTranscriptionPromptBytes {
			problems = append(problems, "Context and vocabulary exceed the 8,192-byte budget")
		}
	}
	return strings.Join(problems, "; ")
}

func vocabularyPrompt(context, terms string) string {
	if terms == "" {
		return context
	}
	if strings.TrimSpace(context) == "" {
		return terms
	}
	return context + "\n\n" + terms
}

// WithVocabulary projects into an immutable request snapshot. Unsupported
// adapters omit hints; supported adapters reject excess text rather than truncate.
func WithVocabulary(v Settings, voice bool) (Settings, error) {
	// Always rebuild request-only hints, including disabled/unsupported paths.
	options := &v.TranscriptionOptions
	if voice {
		options = &v.VoiceTranscription.TranscriptionOptions
		v.VoiceTranscription.realtimeOptions = modelprofile.NemotronOptions{}
	}
	options.hotwords, options.vocabulary, options.vocabularyBoost = "", "", 0
	enabled := v.Vocabulary.Files
	s := VocabularySelection{Backend: v.CompatibilityProfile, ModelProfile: v.ModelProfile, Context: v.TranscriptionOptions.Prompt}
	if voice {
		enabled = v.Vocabulary.Voice
		r := v.VoiceTranscription
		s = VocabularySelection{Backend: r.CompatibilityProfile, ModelProfile: r.ModelProfile, Context: r.TranscriptionOptions.Prompt, Realtime: r.Realtime}
	}
	if !enabled || strings.TrimSpace(v.Vocabulary.Terms) == "" {
		return v, nil
	}
	support := PreviewVocabulary(v.Vocabulary, s)
	if support.Mode == "" {
		return v, nil
	}
	if support.Problem != "" {
		return v, errors.New("Vocabulary: " + support.Problem)
	}
	terms := VocabularyTerms(v.Vocabulary.Terms)
	switch support.Mode {
	case "hotwords":
		options.hotwords = terms
	case "prompt":
		options.Prompt = vocabularyPrompt(options.Prompt, terms)
	case "speech-contexts":
		if voice && s.Realtime {
			v.VoiceTranscription.realtimeOptions = modelprofile.NemotronOptions{Vocabulary: terms, Boost: v.Vocabulary.Boost}
		} else {
			options.vocabulary = terms
			options.vocabularyBoost = v.Vocabulary.Boost
		}
	}
	return v, nil
}
