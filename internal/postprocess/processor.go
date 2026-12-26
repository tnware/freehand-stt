package postprocess

import (
	"context"
	"errors"
	"log/slog"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/tnware/freehand-stt/internal/config"
	"github.com/tnware/freehand-stt/internal/diagnostics"
	"go.tnw.sh/freehand/compatibility"
	"go.tnw.sh/freehand/inference"
	"go.tnw.sh/freehand/modelprofile"
)

type Processor struct {
	client *inference.Client
	logger *slog.Logger
}

type Result struct {
	Text     string
	Metadata inference.ResponseMetadata
}

func New(client *inference.Client, logger *slog.Logger) *Processor {
	return &Processor{client: client, logger: logger}
}

// ProcessWithCredential uses the operation-scoped credential captured with
// cfg. Callers supply both from one coherent settings snapshot so a later
// credential replacement cannot alter an active request.
func (p *Processor) ProcessWithCredential(ctx context.Context, cfg config.PostProcessingSettings, raw, key string) (Result, error) {
	if err := config.ValidatePostProcessing(cfg); err != nil {
		return Result{}, err
	}
	if p == nil || p.client == nil {
		return Result{}, errors.New("post-processing client is unavailable")
	}

	contract, err := modelprofile.Resolve(modelprofile.ID(cfg.Preset), cfg.CompatibilityProfile, compatibility.PostProcessing)
	if err != nil {
		return Result{}, err
	}
	options := cfg.GenerationOptions
	if contract.ReasoningOffRequired {
		// Generic cannot send a reasoning override; the server must disable it.
		options.DisableReasoning = options.DisableReasoning || contract.Capabilities.CleanupDisableReasoning
	}

	systemPrompt, userPrompt, err := prompts(cfg, raw)
	if err != nil {
		return Result{}, err
	}
	started := time.Now()
	logger := diagnostics.OperationLogger(ctx, p.logger)
	if p.logger != nil {
		logger.Info("transcript post-processing started",
			"server", serverName(cfg.BaseURL),
			"preset", cfg.Preset,
			"input_characters", utf8.RuneCountInString(raw),
			"timeout_seconds", cfg.TimeoutSeconds,
		)
	}
	requestCtx, cancel := context.WithTimeout(ctx, time.Duration(cfg.TimeoutSeconds)*time.Second)
	defer cancel()
	completion, err := p.client.ChatCompletion(requestCtx, inference.ChatRequest{
		Endpoint:             inference.Endpoint{BaseURL: cfg.BaseURL, AllowInsecureHTTP: cfg.AllowInsecureHTTP, APIKey: key, Headers: nil},
		Model:                cfg.Model,
		SystemPrompt:         systemPrompt,
		UserPrompt:           userPrompt,
		CompatibilityProfile: cfg.CompatibilityProfile,
		ModelProfile:         modelprofile.ID(cfg.Preset),
		Options:              options,
	})
	if err == nil && strings.TrimSpace(completion.Text) == "" {
		err = errors.New("post-processing returned an empty transcript")
	}
	if p.logger != nil {
		if err != nil {
			kind := diagnostics.ErrorKind(err)
			level, outcome := slog.LevelWarn, "failed"
			if kind == "cancelled" {
				level, outcome = slog.LevelInfo, "cancelled"
			}
			logger.Log(ctx, level, "transcript post-processing "+outcome,
				"server", serverName(cfg.BaseURL),
				"preset", cfg.Preset,
				"duration_ms", time.Since(started).Milliseconds(),
				"outcome", outcome,
				"error_kind", kind,
			)
		} else {
			logger.Info("transcript post-processing completed",
				"outcome", "completed",
				"server", serverName(cfg.BaseURL),
				"preset", cfg.Preset,
				"output_characters", utf8.RuneCountInString(completion.Text),
				"duration_ms", time.Since(started).Milliseconds(),
			)
		}
	}
	return Result{Text: completion.Text, Metadata: completion.Metadata}, err
}

func prompts(cfg config.PostProcessingSettings, raw string) (string, string, error) {
	if cfg.Preset == config.PostProcessingPresetS1Mini {
		return modelprofile.BuildS1MiniPrompts(raw, modelprofile.S1MiniOptions{Styling: cfg.Styling, Structure: cfg.Structure, Context: cfg.Context})
	}
	return strings.TrimSpace(cfg.SystemPrompt), raw, nil
}

func serverName(baseURL string) string {
	trimmed := strings.TrimPrefix(strings.TrimPrefix(baseURL, "https://"), "http://")
	server, _, _ := strings.Cut(trimmed, "/")
	return server
}
