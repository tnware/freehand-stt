package dictation

import (
	"context"
	"errors"

	"github.com/tnware/freehand-stt/internal/config"
	"go.tnw.sh/freehand/realtime"
)

func openRealtime(ctx context.Context, cfg config.VoiceTranscriptionSettings, key string, publish func(realtime.Update), failed func()) (*realtime.Session, error) {
	if !cfg.Realtime {
		return nil, errors.New("realtime transcription is not enabled")
	}
	if err := config.ValidateVoiceRecording(cfg); err != nil {
		return nil, err
	}
	return realtime.Open(ctx, realtime.Options{
		OnFailure:            failed,
		CompatibilityProfile: cfg.CompatibilityProfile, ModelProfile: cfg.ModelProfile,
		BaseURL: cfg.BaseURL, AllowInsecureHTTP: cfg.AllowInsecureHTTP,
		AuthenticationMode: realtime.AuthenticationMode(cfg.AuthenticationMode),
		Model:              cfg.Model, Language: cfg.Language, Headers: cfg.Headers,
		TranscriptionOptions: cfg.TranscriptionOptions.Inference(), Nemotron: cfg.RealtimeOptions(),
	}, key, publish)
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
