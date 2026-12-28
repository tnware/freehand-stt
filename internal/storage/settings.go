package storage

import (
	"context"

	"github.com/tnware/freehand-stt/internal/config"
	"github.com/tnware/freehand-stt/internal/savedconnection"
	"github.com/tnware/freehand-stt/internal/storage/dbgen"
	"go.tnw.sh/freehand/compatibility"
	"go.tnw.sh/freehand/managedruntime"
	"go.tnw.sh/freehand/modelprofile"
)

func boolean(v bool) int64 {
	if v {
		return 1
	}
	return 0
}
func writeSettings(ctx context.Context, q *dbgen.Queries, v config.Settings) error {
	if err := q.PutVocabulary(ctx, dbgen.PutVocabularyParams{Terms: v.Vocabulary.Terms, Voice: boolean(v.Vocabulary.Voice), Files: boolean(v.Vocabulary.Files), Boost: v.Vocabulary.Boost}); err != nil {
		return err
	}
	r := v.VoiceTranscription
	if err := q.PutVoiceTranscription(ctx, dbgen.PutVoiceTranscriptionParams{NemoDisablePunctuation: boolean(r.TranscriptionOptions.NeMo.DisablePunctuation), NemoNormalize: boolean(r.TranscriptionOptions.NeMo.Normalize), NemoProfanityFilter: boolean(r.TranscriptionOptions.NeMo.ProfanityFilter), NemoEndpointingMs: int64(r.TranscriptionOptions.NeMo.EndpointingMilliseconds), Realtime: boolean(r.Realtime), ModelProfile: string(r.ModelProfile), Model: r.Model, Language: r.Language, Captions: boolean(r.Captions), TimeoutSeconds: int64(r.TimeoutSeconds), Prompt: r.TranscriptionOptions.Prompt, TemperatureOverride: boolean(r.TranscriptionOptions.TemperatureOverride), Temperature: r.TranscriptionOptions.Temperature}); err != nil {
		return err
	}

	if err := q.PutPreferences(ctx, dbgen.PutPreferencesParams{
		ToggleShortcut:          v.ToggleShortcut,
		ShowShortcut:            v.ShowShortcut,
		HoldShortcut:            v.HoldShortcut,
		MicrophoneID:            v.MicrophoneID,
		MaxDurationSeconds:      int64(v.MaxDurationSeconds),
		AutoInsert:              boolean(v.AutoInsert),
		StartWithWindows:        boolean(v.StartWithWindows),
		ShowWindowOnLaunch:      boolean(v.ShowWindowOnLaunch),
		CheckForUpdates:         boolean(v.CheckForUpdates),
		SetupCompleted:          boolean(v.SetupCompleted),
		UseMica:                 boolean(v.UseMica),
		AppearanceMode:          string(v.AppearanceMode),
		OverlayEnabled:          boolean(v.OverlayEnabled),
		OverlaySizePercent:      int64(v.OverlaySizePercent),
		OverlayOpacityPercent:   int64(v.OverlayOpacityPercent),
		OverlayTopOffset:        int64(v.OverlayTopOffset),
		OverlayGlowPercent:      int64(v.OverlayGlowPercent),
		OverlayLayout:           string(v.OverlayLayout),
		OverlayAnchor:           string(v.OverlayAnchor),
		OverlayVisibility:       string(v.OverlayVisibility),
		OverlayMotion:           string(v.OverlayMotion),
		OverlaySurface:          string(v.OverlaySurface),
		OverlayVisualizer:       string(v.OverlayVisualizer),
		HistoryEnabled:          boolean(v.HistoryEnabled),
		VadEnabled:              boolean(v.VADEnabled),
		VadMode:                 string(v.VADMode),
		VadActivitySilenceMs:    int64(v.VADActivitySilenceMS),
		SilenceTrimming:         boolean(v.SilenceTrimming),
		SpeechPaddingMs:         int64(v.SpeechPaddingMS),
		AutoStopEnabled:         boolean(v.AutoStopEnabled),
		AutoStopSilenceMs:       int64(v.AutoStopSilenceMS),
		AutoStopMinimumSpeechMs: int64(v.AutoStopMinimumSpeechMS),
		SilenceSplitting:        boolean(v.SilenceSplitting),
		SegmentSeconds:          int64(v.SegmentSeconds),
		SegmentSilenceMs:        int64(v.SegmentSilenceMS),
	}); err != nil {
		return err
	}
	if err := q.PutLiveInsert(ctx, boolean(v.LiveInsert)); err != nil {
		return err
	}
	if err := q.PutCopyShortcut(ctx, v.CopyShortcut); err != nil {
		return err
	}

	if err := q.PutTranscription(ctx, dbgen.PutTranscriptionParams{NemoDisablePunctuation: boolean(v.TranscriptionOptions.NeMo.DisablePunctuation), NemoNormalize: boolean(v.TranscriptionOptions.NeMo.Normalize), NemoProfanityFilter: boolean(v.TranscriptionOptions.NeMo.ProfanityFilter), NemoEndpointingMs: int64(v.TranscriptionOptions.NeMo.EndpointingMilliseconds),
		ModelProfile:                            string(modelprofile.Effective(v.ModelProfile)),
		Model:                                   v.Model,
		Language:                                v.Language,
		TranscriptionTimeoutSeconds:             int64(v.TranscriptionTimeoutSeconds),
		FileTranscriptionTimeoutSeconds:         int64(v.FileTranscriptionTimeoutSeconds),
		TranscriptionOptionsPrompt:              v.TranscriptionOptions.Prompt,
		TranscriptionOptionsTemperatureOverride: boolean(v.TranscriptionOptions.TemperatureOverride),
		TranscriptionOptionsTemperature:         v.TranscriptionOptions.Temperature,
	}); err != nil {
		return err
	}
	if err := q.PutCleanup(ctx, dbgen.PutCleanupParams{
		GenerationOptionsLimitOutputTokens: boolean(v.PostProcessing.GenerationOptions.LimitOutputTokens),
		GenerationOptionsMaxOutputTokens:   int64(v.PostProcessing.GenerationOptions.MaxOutputTokens),
		GenerationOptionsDisableReasoning:  boolean(v.PostProcessing.GenerationOptions.DisableReasoning),
		Enabled:                            boolean(v.PostProcessing.Enabled),
		Model:                              v.PostProcessing.Model,
		Preset:                             string(v.PostProcessing.Preset),
		SystemPrompt:                       v.PostProcessing.SystemPrompt,
		Styling:                            v.PostProcessing.Styling,
		Structure:                          v.PostProcessing.Structure,
		Context:                            v.PostProcessing.Context,
		TimeoutSeconds:                     int64(v.PostProcessing.TimeoutSeconds),
	}); err != nil {
		return err
	}
	if err := q.PutSpeech(ctx, dbgen.PutSpeechParams{
		SpeechLanguage:     v.TextToSpeech.Options.Language,
		SpeechInstructions: v.TextToSpeech.Options.Instructions,
		ModelProfile:       string(modelprofile.Effective(v.TextToSpeech.ModelProfile)),
		Enabled:            boolean(v.TextToSpeech.Enabled),
		Model:              v.TextToSpeech.Model,
		Voice:              v.TextToSpeech.Voice,
		Speed:              v.TextToSpeech.Speed,
		TimeoutSeconds:     int64(v.TextToSpeech.TimeoutSeconds),
	}); err != nil {
		return err
	}
	return nil
}
func readSettings(ctx context.Context, q *dbgen.Queries) (config.Settings, error) {
	v := config.Default()
	managed, err := q.ListManagedInstances(ctx)
	if err != nil {
		return v, err
	}
	for _, i := range managed {
		v.ManagedRuntimes = append(v.ManagedRuntimes, managedruntime.Instance{
			ID: i.ID, Name: i.Name, Provider: managedruntime.ProviderID(i.Provider), Model: i.Model,
			SpeechModel: i.SpeechModel, CleanupModel: i.CleanupModel, DiarizationModel: i.DiarizationModel,
			AutoStart: i.AutoStart != 0,
		})
	}
	vocabulary, err := q.GetVocabulary(ctx)
	if err != nil {
		return v, err
	}
	v.Vocabulary = config.VocabularySettings{Terms: config.VocabularyTerms(vocabulary.Terms), Voice: vocabulary.Voice != 0, Files: vocabulary.Files != 0, Boost: vocabulary.Boost}
	rPreferences, err := q.GetPreferences(ctx)
	if err != nil {
		return v, err
	}
	v.ToggleShortcut = rPreferences.ToggleShortcut
	v.ShowShortcut = rPreferences.ShowShortcut
	v.HoldShortcut = rPreferences.HoldShortcut
	v.MicrophoneID = rPreferences.MicrophoneID
	v.MaxDurationSeconds = int(rPreferences.MaxDurationSeconds)
	v.AutoInsert = rPreferences.AutoInsert != 0
	v.LiveInsert = rPreferences.LiveInsert != 0
	v.CopyShortcut = rPreferences.CopyShortcut
	v.StartWithWindows = rPreferences.StartWithWindows != 0
	v.ShowWindowOnLaunch = rPreferences.ShowWindowOnLaunch != 0
	v.CheckForUpdates = rPreferences.CheckForUpdates != 0
	v.SetupCompleted = rPreferences.SetupCompleted != 0
	v.UseMica = rPreferences.UseMica != 0
	v.AppearanceMode = config.AppearanceMode(rPreferences.AppearanceMode)
	v.OverlayEnabled = rPreferences.OverlayEnabled != 0
	v.OverlaySizePercent = int(rPreferences.OverlaySizePercent)
	v.OverlayOpacityPercent = int(rPreferences.OverlayOpacityPercent)
	v.OverlayTopOffset = int(rPreferences.OverlayTopOffset)
	v.OverlayGlowPercent = int(rPreferences.OverlayGlowPercent)
	v.OverlayLayout = config.OverlayLayout(rPreferences.OverlayLayout)
	v.OverlayAnchor = config.OverlayAnchor(rPreferences.OverlayAnchor)
	v.OverlayVisibility = config.OverlayVisibility(rPreferences.OverlayVisibility)
	v.OverlayMotion = config.OverlayMotion(rPreferences.OverlayMotion)
	v.OverlaySurface = config.OverlaySurface(rPreferences.OverlaySurface)
	v.OverlayVisualizer = config.OverlayVisualizer(rPreferences.OverlayVisualizer)
	v.HistoryEnabled = rPreferences.HistoryEnabled != 0
	v.VADEnabled = rPreferences.VadEnabled != 0
	v.VADMode = config.VADMode(rPreferences.VadMode)
	v.VADActivitySilenceMS = int(rPreferences.VadActivitySilenceMs)
	v.SilenceTrimming = rPreferences.SilenceTrimming != 0
	v.SpeechPaddingMS = int(rPreferences.SpeechPaddingMs)
	v.AutoStopEnabled = rPreferences.AutoStopEnabled != 0
	v.AutoStopSilenceMS = int(rPreferences.AutoStopSilenceMs)
	v.AutoStopMinimumSpeechMS = int(rPreferences.AutoStopMinimumSpeechMs)
	v.SilenceSplitting = rPreferences.SilenceSplitting != 0
	v.SegmentSeconds = int(rPreferences.SegmentSeconds)
	v.SegmentSilenceMS = int(rPreferences.SegmentSilenceMs)
	rTranscription, err := q.GetTranscription(ctx)
	if err != nil {
		return v, err
	}
	v.ModelProfile = modelprofile.ID(rTranscription.ModelProfile)
	v.Model = rTranscription.Model
	v.Language = rTranscription.Language
	v.TranscriptionTimeoutSeconds = int(rTranscription.TranscriptionTimeoutSeconds)
	v.FileTranscriptionTimeoutSeconds = int(rTranscription.FileTranscriptionTimeoutSeconds)
	v.TranscriptionOptions.NeMo = compatibility.NeMoOptions{DisablePunctuation: rTranscription.NemoDisablePunctuation != 0, Normalize: rTranscription.NemoNormalize != 0, ProfanityFilter: rTranscription.NemoProfanityFilter != 0, EndpointingMilliseconds: int(rTranscription.NemoEndpointingMs)}
	v.TranscriptionOptions.Prompt = rTranscription.TranscriptionOptionsPrompt
	v.TranscriptionOptions.TemperatureOverride = rTranscription.TranscriptionOptionsTemperatureOverride != 0
	v.TranscriptionOptions.Temperature = rTranscription.TranscriptionOptionsTemperature
	rCleanup, err := q.GetCleanup(ctx)
	if err != nil {
		return v, err
	}
	v.PostProcessing.GenerationOptions.LimitOutputTokens = rCleanup.GenerationOptionsLimitOutputTokens != 0
	v.PostProcessing.GenerationOptions.MaxOutputTokens = int(rCleanup.GenerationOptionsMaxOutputTokens)
	v.PostProcessing.GenerationOptions.DisableReasoning = rCleanup.GenerationOptionsDisableReasoning != 0
	v.PostProcessing.Enabled = rCleanup.Enabled != 0
	v.PostProcessing.Model = rCleanup.Model
	v.PostProcessing.Preset = config.PostProcessingPreset(rCleanup.Preset)
	v.PostProcessing.SystemPrompt = rCleanup.SystemPrompt
	v.PostProcessing.Styling = rCleanup.Styling
	v.PostProcessing.Structure = rCleanup.Structure
	v.PostProcessing.Context = rCleanup.Context
	v.PostProcessing.TimeoutSeconds = int(rCleanup.TimeoutSeconds)
	rSpeech, err := q.GetSpeech(ctx)
	if err != nil {
		return v, err
	}
	v.TextToSpeech.Enabled = rSpeech.Enabled != 0
	v.TextToSpeech.ModelProfile = modelprofile.ID(rSpeech.ModelProfile)
	v.TextToSpeech.Options = modelprofile.SpeechOptions{Language: rSpeech.SpeechLanguage, Instructions: rSpeech.SpeechInstructions}
	v.TextToSpeech.Model = rSpeech.Model
	v.TextToSpeech.Voice = rSpeech.Voice
	v.TextToSpeech.Speed = rSpeech.Speed
	v.TextToSpeech.TimeoutSeconds = int(rSpeech.TimeoutSeconds)
	r, err := q.GetVoiceTranscription(ctx)
	if err != nil {
		return v, err
	}
	v.VoiceTranscription = config.VoiceTranscriptionSettings{CompatibilityProfile: v.VoiceTranscription.CompatibilityProfile, AuthenticationMode: v.VoiceTranscription.AuthenticationMode, Realtime: r.Realtime != 0, ModelProfile: modelprofile.ID(r.ModelProfile), Model: r.Model, Language: r.Language, Captions: r.Captions != 0, Headers: map[string]string{}, TimeoutSeconds: int(r.TimeoutSeconds), TranscriptionOptions: config.TranscriptionOptions{NeMo: compatibility.NeMoOptions{DisablePunctuation: r.NemoDisablePunctuation != 0, Normalize: r.NemoNormalize != 0, ProfanityFilter: r.NemoProfanityFilter != 0, EndpointingMilliseconds: int(r.NemoEndpointingMs)}, Prompt: r.Prompt, TemperatureOverride: r.TemperatureOverride != 0, Temperature: r.Temperature}}
	return projectSelectedConnections(ctx, q, v)
}

// projectSelectedConnections materializes runtime transport from its single SQL owner.
func projectSelectedConnections(ctx context.Context, q *dbgen.Queries, v config.Settings) (config.Settings, error) {
	rows, err := q.GetSelectedConnectionDetails(ctx)
	if err != nil {
		return v, err
	}
	headers, err := q.ListConnectionHeaders(ctx)
	if err != nil {
		return v, err
	}
	for _, row := range rows {
		d := savedconnection.Details{ManagedInstanceID: row.ManagedInstanceID.String, CompatibilityProfile: compatibility.ID(row.CompatibilityProfile), BaseURL: row.BaseUrl, AllowInsecureHTTP: row.AllowInsecureHttp != 0, AuthenticationMode: config.AuthenticationMode(row.AuthenticationMode), HealthPath: row.HealthPath, Headers: map[string]string{}}
		for _, h := range headers {
			if h.ConnectionID == row.ID && !config.RequestOwnedHeader(h.Name) {
				d.Headers[h.Name] = h.Value
			}
		}
		v = savedconnection.Apply(v, savedconnection.Purpose(row.Purpose), d)
	}
	return v, nil
}
