package connection

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/tnware/freehand-stt/internal/config"
	"github.com/tnware/freehand-stt/internal/credential"
	"github.com/tnware/freehand-stt/internal/savedconnection"
	"github.com/tnware/freehand-stt/internal/settings"
	"go.tnw.sh/freehand/compatibility"
	"go.tnw.sh/freehand/inference"
)

// ServerTestRequest describes a server that is not saved yet. A check that asks
// for an API key uses only the one typed for it, never a stored credential.
type ServerTestRequest struct {
	Purpose         savedconnection.Purpose `json:"purpose"`
	Details         savedconnection.Details `json:"details"`
	CredentialDraft string                  `json:"credentialDraft,omitempty"`
}

// TestServer reads the metadata of an unsaved server.
func (s *Service) TestServer(request ServerTestRequest) ConnectionResult {
	return s.check("server test", func() (savedconnection.Connection, string, ConnectionErrorKind) {
		c := savedconnection.Connection{Uses: []savedconnection.Purpose{request.Purpose}, Details: request.Details}
		if request.Details.ManagedInstanceID != "" || len(request.CredentialDraft) > settings.MaxAPIKeyBytes {
			return c, "", ConnectionErrorInvalidSettings
		}
		if request.Details.AuthenticationMode == config.AuthenticationModeAPIKey && strings.TrimSpace(request.CredentialDraft) == "" {
			return c, "", ConnectionErrorCredentialMissing
		}
		return c, request.CredentialDraft, ""
	})
}

// TestSavedConnection captures one explicit saved endpoint and its isolated credential.
// It performs metadata only and never selects the connection.
func (s *Service) TestSavedConnection(id string) ConnectionResult {
	return s.check("saved connection test", func() (savedconnection.Connection, string, ConnectionErrorKind) {
		if s.savedConnections == nil {
			return savedconnection.Connection{}, "", ConnectionErrorInvalidSettings
		}
		c, key, err := s.savedConnections.ResolveSavedConnection(id)
		switch {
		case err == nil:
			return c, key, ""
		case errors.Is(err, settings.ErrManagedUnavailable):
			return c, "", ConnectionErrorRuntimeUnavailable
		case errors.Is(err, credential.ErrNotFound):
			return c, "", ConnectionErrorCredentialMissing
		default:
			return c, "", ConnectionErrorCredentialUnavailable
		}
	})
}

// check reads one server's metadata. It never invokes a model.
func (s *Service) check(operation string, target func() (savedconnection.Connection, string, ConnectionErrorKind)) (result ConnectionResult) {
	started := time.Now()
	var operationErr error
	s.log().Info(operation + " started")
	defer func() {
		level, outcome, errorKind := metadataLogOutcome(string(result.ErrorKind), operationErr)
		s.log().Log(context.Background(), level, operation+" "+outcome,
			"outcome", outcome, "duration_ms", time.Since(started).Milliseconds(),
			"probe", result.Probe, "reachable", result.Reachable, "http_status", result.HTTPStatus,
			"latency_ms", result.LatencyMilliseconds, "error_kind", errorKind, "model_count", len(result.ModelIDs))
	}()
	result.CheckedAt = time.Now().UTC()
	c, key, failure := target()
	defer func() { key = "" }()
	if failure != "" {
		result.ErrorKind = failure
		return result
	}
	if config.ValidateSTTConnection(c.Details.BaseURL, true, config.AuthenticationModeNone, "", "", nil) != nil {
		result.ErrorKind = ConnectionErrorInvalidURL
		return result
	}
	if savedconnection.ValidateUses(c.Uses, c.Details) != nil {
		result.ErrorKind = ConnectionErrorInvalidSettings
		return result
	}
	if c.Details.AuthenticationMode == config.AuthenticationModeNone {
		key = ""
	}
	health := ""
	if c.Supports(savedconnection.Transcription) || c.Supports(savedconnection.Voice) {
		health = compatibility.TranscriptionHealthPath(c.Details.CompatibilityProfile, c.Details.HealthPath)
	}
	ctx, cancel := s.operationContext(15 * time.Second)
	defer cancel()
	metadata := s.client.TestProfileMetadata(ctx, inference.ProfileMetadataRequest{
		Endpoint:             inference.Endpoint{BaseURL: c.Details.BaseURL, AllowInsecureHTTP: c.Details.AllowInsecureHTTP, APIKey: key, Headers: c.Details.Headers},
		CompatibilityProfile: c.Details.CompatibilityProfile,
		HealthPath:           health,
	})
	operationErr = ctx.Err()
	result.Reachable = metadata.Reachable
	result.Probe = ConnectionProbe(metadata.Probe)
	result.HTTPStatus = metadata.HTTPStatus
	result.LatencyMilliseconds = metadata.LatencyMilliseconds
	result.ErrorKind = ConnectionErrorKind(metadata.ErrorKind)
	result.ModelIDs = metadata.ModelIDs
	result.Models = metadata.Models
	result.ServerVersion = metadata.ServerVersion
	return result
}
