package connection

import (
	"context"
	"errors"
	"log/slog"
	"time"

	"go.tnw.sh/freehand/inference"
)

type ConnectionProbe string

const (
	ConnectionProbeHealth ConnectionProbe = "health"
	ConnectionProbeModels ConnectionProbe = "models"
)

type ConnectionErrorKind string

const (
	ConnectionErrorCredentialMissing     ConnectionErrorKind = "credential_missing"
	ConnectionErrorCredentialUnavailable ConnectionErrorKind = "credential_unavailable"
	ConnectionErrorRuntimeUnavailable    ConnectionErrorKind = "runtime_unavailable"
	ConnectionErrorDNS                   ConnectionErrorKind = "dns"
	ConnectionErrorTLS                   ConnectionErrorKind = "tls"
	ConnectionErrorHTTP                  ConnectionErrorKind = "http"
	ConnectionErrorResponseTooLarge      ConnectionErrorKind = "response_too_large"
	ConnectionErrorResponse              ConnectionErrorKind = "response"
	ConnectionErrorInvalidURL            ConnectionErrorKind = "invalid_url"
	ConnectionErrorInvalidSettings       ConnectionErrorKind = "invalid_settings"
	ConnectionErrorTimeout               ConnectionErrorKind = "timeout"
	ConnectionErrorCancelled             ConnectionErrorKind = inference.KindCancelled
	ConnectionErrorNetwork               ConnectionErrorKind = "network"
)

type ConnectionResult struct {
	Models              []inference.ModelMetadata `json:"models,omitempty"`
	ServerVersion       string                    `json:"serverVersion,omitempty"`
	Reachable           bool                      `json:"reachable"`
	Probe               ConnectionProbe           `json:"probe"`
	HTTPStatus          int                       `json:"httpStatus"`
	LatencyMilliseconds int64                     `json:"latencyMilliseconds"`
	ErrorKind           ConnectionErrorKind       `json:"errorKind"`
	CheckedAt           time.Time                 `json:"checkedAt"`
	ModelIDs            []string                  `json:"modelIDs"`
}

// metadataLogOutcome uses the probe's bounded result taxonomy. Capture ctxErr
// before the operation's deferred cancel: cleanup must not turn a failure into
// cancellation, and cancellation after a successful result must not hide it.
// This affects diagnostics only, not the renderer's existing result contract.
func metadataLogOutcome(errorKind string, ctxErr error) (slog.Level, string, string) {
	if errorKind == "" {
		return slog.LevelInfo, "completed", ""
	}
	if errorKind == inference.KindCancelled || errors.Is(ctxErr, context.Canceled) {
		return slog.LevelInfo, "cancelled", inference.KindCancelled
	}
	switch errorKind {
	case "invalid_settings", "invalid_url", "credential_missing", "unsupported":
		return slog.LevelWarn, "failed", errorKind
	default:
		return slog.LevelError, "failed", errorKind
	}
}
