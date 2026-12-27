package connection

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/tnware/freehand-stt/internal/config"
	"github.com/tnware/freehand-stt/internal/credential"
	"github.com/tnware/freehand-stt/internal/savedconnection"
	"github.com/tnware/freehand-stt/internal/settings"
	"go.tnw.sh/freehand/inference"
)

type keyFake struct {
	value string
	reads int
}

func (f *keyFake) Get() (string, error) {
	f.reads++
	if f.value == "" {
		return "", credential.ErrNotFound
	}
	return f.value, nil
}
func (f *keyFake) Set(value string) error { f.value = value; return nil }
func (f *keyFake) Delete() error          { f.value = ""; return nil }
func (f *keyFake) Configured() bool       { return f.value != "" }

func sttRequest(cfg config.Settings, draft string) ConnectionTestRequest {
	return ConnectionTestRequest{
		BaseURL: cfg.BaseURL, AllowInsecureHTTP: cfg.AllowInsecureHTTP,
		AuthenticationMode: cfg.AuthenticationMode, Model: cfg.Model,
		HealthPath: cfg.HealthPath, Headers: cfg.Headers, CredentialDraft: draft,
	}
}

func TestConnectionReturnsStructuredCredentialFailure(t *testing.T) {
	service := NewService(&keyFake{}, &keyFake{}, &keyFake{}, inference.New(), nil)
	cfg := config.Default()
	cfg.BaseURL = "https://example.test/v1"
	cfg.Model = "speech/stt"
	cfg.AuthenticationMode = config.AuthenticationModeAPIKey
	result := service.TestConnection(sttRequest(cfg, ""))
	if result.ErrorKind != ConnectionErrorCredentialMissing || result.Reachable || result.Probe != ConnectionProbeModels || result.ModelPresence != ModelPresenceUnavailable {
		t.Fatalf("connection result = %#v", result)
	}
}

func TestStoredKeyWithSurroundingWhitespaceStaysLocal(t *testing.T) {
	client := inference.NewWithHTTPClient(&http.Client{Transport: metadataLogTransport(func(_ *http.Request) (*http.Response, error) {
		t.Fatal("invalid stored credential reached the server")
		return nil, nil
	})})
	keys := &keyFake{value: " fixture-key\t"}
	service := NewService(keys, &keyFake{}, &keyFake{}, client, nil)
	cfg := config.Default()
	cfg.BaseURL = "https://example.test/v1"
	cfg.Model = "fixture"
	cfg.AuthenticationMode = config.AuthenticationModeAPIKey

	result := service.TestConnection(sttRequest(cfg, ""))
	if result.ErrorKind != ConnectionErrorInvalidSettings || result.Reachable || keys.reads != 1 {
		t.Fatalf("invalid stored credential was not rejected locally: %+v", result)
	}
	_, err := client.Transcribe(context.Background(), inference.TranscriptionRequest{
		Endpoint: inference.Endpoint{BaseURL: cfg.BaseURL, APIKey: keys.value},
		Model:    cfg.Model,
		WAV:      []byte("synthetic audio"),
	})
	failure, ok := errors.AsType[*inference.Error](err)
	if !ok || failure.Kind != inference.KindInvalidSettings {
		t.Fatal("transcription did not reject the stored credential as invalid settings")
	}
	if keys.value != " fixture-key\t" {
		t.Fatal("credential was changed during validation")
	}
}

func TestConnectionUsesDraftWithoutPersistingOrReadingStoredCredential(t *testing.T) {
	server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, request *http.Request) {
		if got := request.Header.Get("Authorization"); got != "Bearer draft-secret" {
			t.Errorf("authorization = %q", got)
		}
		_, _ = w.Write([]byte(`{"data":[]}`))
	}))
	defer server.Close()
	cfg := config.Default()
	cfg.BaseURL = server.URL
	cfg.AuthenticationMode = config.AuthenticationModeAPIKey
	keys := &keyFake{}
	service := NewService(keys, &keyFake{}, &keyFake{}, inference.NewWithHTTPClient(server.Client()), nil)
	result := service.TestConnection(sttRequest(cfg, "draft-secret"))
	if result.ErrorKind != "" || !result.Reachable || keys.reads != 0 || keys.value != "" {
		t.Fatalf("result=%#v reads=%d stored=%q", result, keys.reads, keys.value)
	}
}

func TestConnectionNoAuthOmitsAuthorizationAndCredentialLookup(t *testing.T) {
	server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, request *http.Request) {
		if authorization := request.Header.Get("Authorization"); authorization != "" {
			t.Errorf("unexpected authorization header %q", authorization)
		}
		_, _ = w.Write([]byte(`{"data":[{"id":"speech/stt"}]}`))
	}))
	defer server.Close()
	cfg := config.Default()
	cfg.BaseURL = server.URL
	cfg.AuthenticationMode = config.AuthenticationModeNone
	keys := &keyFake{value: "preserved"}
	service := NewService(keys, &keyFake{}, &keyFake{}, inference.NewWithHTTPClient(server.Client()), nil)
	result := service.TestConnection(sttRequest(cfg, "ignored-draft"))
	if !result.Reachable || result.ErrorKind != "" || keys.reads != 0 {
		t.Fatalf("result=%#v reads=%d", result, keys.reads)
	}
}

func TestTextToSpeechConnectionUsesDedicatedCredentialAndDiscoversModels(t *testing.T) {
	server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, request *http.Request) {
		if request.URL.Path != "/v1/models" || request.Header.Get("Authorization") != "Bearer tts-secret" {
			t.Errorf("request path=%q authorization=%q", request.URL.Path, request.Header.Get("Authorization"))
		}
		_, _ = w.Write([]byte(`{"data":[{"id":"tts-1"},{"id":"local/kokoro"}]}`))
	}))
	defer server.Close()
	ttsKeys := &keyFake{value: "tts-secret"}
	service := NewService(&keyFake{value: "stt-secret"}, &keyFake{value: "processing-secret"}, ttsKeys, inference.NewWithHTTPClient(server.Client()), nil)
	result := service.TestTextToSpeechConnection(TextToSpeechConnectionTestRequest{BaseURL: server.URL + "/v1", AuthenticationMode: config.AuthenticationModeAPIKey})
	if !result.Reachable || result.ErrorKind != "" || len(result.ModelIDs) != 2 || result.ModelIDs[1] != "local/kokoro" || ttsKeys.reads != 1 {
		t.Fatalf("result=%#v tts key reads=%d", result, ttsKeys.reads)
	}
}

type savedSourceFake struct {
	connection savedconnection.Connection
	key        string
	err        error
	requested  string
}

func (f *savedSourceFake) ResolveSavedConnection(id string) (savedconnection.Connection, string, error) {
	f.requested = id
	return f.connection, f.key, f.err
}
func TestSavedConnectionUsesOnlyItsOwnCredentialAndMetadata(t *testing.T) {
	requests := 0
	wantAuth := "Bearer inactive-fixture"
	server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests++
		if r.Method != "GET" || r.URL.Path != "/v1/models" || r.Header.Get("Authorization") != wantAuth {
			t.Error("saved probe used wrong route, method, or credential")
		}
		_, _ = w.Write([]byte(`{"data":[{"id":"chosen-model"}]}`))
	}))
	defer server.Close()
	cfg := config.Default()
	cfg.BaseURL = server.URL + "/v1"
	cfg.AuthenticationMode = config.AuthenticationModeAPIKey
	source := &savedSourceFake{connection: savedconnection.Connection{ID: "inactive", Uses: []savedconnection.Purpose{savedconnection.Transcription}, Details: savedconnection.Extract(cfg, savedconnection.Transcription)}, key: "inactive-fixture"}
	active := &keyFake{value: "active-fixture"}
	service := NewService(active, active, active, inference.NewWithHTTPClient(server.Client()), nil, source)
	result := service.TestSavedConnection("inactive")
	if !result.Reachable || result.ErrorKind != "" || source.requested != "inactive" || active.reads != 0 || requests != 1 {
		t.Fatalf("saved metadata result=%#v reads=%d requests=%d", result, active.reads, requests)
	}
	wantAuth = ""
	source.connection.Details.AuthenticationMode = config.AuthenticationModeNone
	if result := service.TestSavedConnection("inactive-no-auth"); !result.Reachable || requests != 2 || active.reads != 0 {
		t.Fatal("no-auth saved metadata failed")
	}
	source.connection.Details.AuthenticationMode = config.AuthenticationModeAPIKey
	source.err = credential.ErrNotFound
	result = service.TestSavedConnection("missing-key")
	if result.ErrorKind != ConnectionErrorCredentialMissing || active.reads != 0 || requests != 2 {
		t.Fatal("missing saved credential fell back to an active credential or sent a request")
	}
	source.err = settings.ErrManagedUnavailable
	result = service.TestSavedConnection("stopped-local-instance")
	if result.ErrorKind != "runtime_unavailable" || result.Reachable || active.reads != 0 || requests != 2 {
		t.Fatal("stopped runtime was treated as a key failure or sent a request")
	}
	for _, check := range result.Checks {
		if check.Kind == CheckAuthentication && check.Status == CheckAttention {
			t.Fatal("stopped local runtime incorrectly requested credential recovery")
		}
	}
}
