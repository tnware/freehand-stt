package dictation

import (
	"context"
	"errors"

	"github.com/tnware/freehand-stt/internal/config"
	"github.com/tnware/freehand-stt/internal/settings"
	"go.tnw.sh/freehand/compatibility"
	"go.tnw.sh/freehand/local"
	"go.tnw.sh/freehand/managedruntime"
	"go.tnw.sh/freehand/modelprofile"
	"go.tnw.sh/freehand/realtime"
)

func openRealtime(ctx context.Context, profile settings.RequestProfile, publish func(realtime.Update), failed func()) (*realtime.Session, error) {
	cfg := profile.Settings.VoiceTranscription
	if !cfg.Realtime {
		return nil, errors.New("realtime transcription is not enabled")
	}
	if err := config.ValidateVoiceRecording(cfg); err != nil {
		return nil, err
	}
	options, err := realtimeOptions(cfg, profile.ManagedRealtime)
	if err != nil {
		return nil, err
	}
	options.OnFailure = failed
	return realtime.Open(ctx, options, profile.VoiceCredential, publish)
}

// realtimeOptions sends only what the live protocol accepts. Voice keeps its
// completed-transcription prompt, temperature, and language while live mode is
// on, so those saved preferences must not reach or fail a live session.
func realtimeOptions(cfg config.VoiceTranscriptionSettings, ep *managedruntime.ResolvedEndpoint) (realtime.Options, error) {
	contract, err := modelprofile.Resolve(cfg.ModelProfile, cfg.CompatibilityProfile, compatibility.Realtime)
	if err != nil {
		return realtime.Options{}, err
	}
	var controls compatibility.TranscriptionOptions
	if contract.Backend.ID == compatibility.NeMoSpeechV1 {
		controls.NeMo = cfg.TranscriptionOptions.NeMo
	}
	language := ""
	if contract.Profile.RealtimeLanguageHint {
		language = cfg.Language
	}
	if cfg.ManagedInstanceID != "" {
		if ep == nil || ep.InstanceID != cfg.ManagedInstanceID {
			return realtime.Options{}, settings.ErrManagedUnavailable
		}
		return (local.RealtimeOptions{
			Language: language, NeMo: controls.NeMo, Nemotron: cfg.RealtimeOptions(),
		}).ForEndpoint(*ep)
	}
	return realtime.Options{
		CompatibilityProfile: cfg.CompatibilityProfile, ModelProfile: cfg.ModelProfile,
		BaseURL: cfg.BaseURL, AllowInsecureHTTP: cfg.AllowInsecureHTTP,
		AuthenticationMode: realtime.AuthenticationMode(cfg.AuthenticationMode),
		Model:              cfg.Model, Language: language, Headers: cfg.Headers,
		TranscriptionOptions: controls,
		Nemotron:             cfg.RealtimeOptions(),
	}, nil
}

func realtimeFailed(session *realtime.Session) <-chan struct{} {
	if session == nil {
		return nil
	}
	return session.Failed()
}

func (c *recorder) publishLive(generation uint64, update realtime.Update) {
	c.mu.Lock()
	if c.closed.Load() || c.status.Generation != generation || (c.status.State != Recording && c.status.State != Transcribing) {
		c.mu.Unlock()
		return
	}
	typing := c.typing
	c.status.LiveFinal = update.Final
	c.status.LivePartial = update.Partial
	status := c.status
	c.mu.Unlock()
	c.publish(status)
	typing.offer(update)
}

func (c *recorder) publishTypingState(generation uint64, message string) {
	c.mu.Lock()
	if c.closed.Load() || c.status.Generation != generation || (c.status.State != Recording && c.status.State != Transcribing) {
		c.mu.Unlock()
		return
	}
	if c.status.Message == message {
		c.mu.Unlock()
		return
	}
	c.status.Message = message
	status := c.status
	c.mu.Unlock()
	c.publish(status)
}

func (c *recorder) abortLiveTyping(generation uint64) {
	c.mu.Lock()
	if c.status.Generation != generation {
		c.mu.Unlock()
		return
	}
	typing := c.typing
	c.mu.Unlock()
	typing.abort()
}
