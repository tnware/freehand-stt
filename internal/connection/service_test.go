package connection

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/tnware/freehand-stt/internal/config"
	"github.com/tnware/freehand-stt/internal/credential"
	"github.com/tnware/freehand-stt/internal/savedconnection"
	"github.com/tnware/freehand-stt/internal/settings"
	"go.tnw.sh/freehand/inference"
)

// unsaved describes a server the way the add-server card does.
func unsaved(baseURL string, mode config.AuthenticationMode, draft string) ServerTestRequest {
	return ServerTestRequest{Purpose: savedconnection.Voice, CredentialDraft: draft, Details: savedconnection.Details{BaseURL: baseURL, AuthenticationMode: mode}}
}

func TestUnsavedServerNeverUsesAStoredCredential(t *testing.T) {
	requests := 0
	wantAuth := "Bearer draft-secret"
	server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests++
		if r.Method != "GET" || r.URL.Path != "/v1/models" || r.Header.Get("Authorization") != wantAuth {
			t.Error("unsaved server received the wrong route, method, or credential")
		}
		_, _ = w.Write([]byte(`{"data":[{"id":"speech/stt"}]}`))
	}))
	defer server.Close()
	source := &savedSourceFake{key: "stored-secret"}
	service := NewService(inference.NewWithHTTPClient(server.Client()), source, nil)
	if result := service.TestServer(unsaved(server.URL+"/v1", config.AuthenticationModeAPIKey, "")); result.ErrorKind != ConnectionErrorCredentialMissing || requests != 0 {
		t.Fatalf("missing key result=%#v requests=%d", result, requests)
	}
	if result := service.TestServer(unsaved(server.URL+"/v1", config.AuthenticationModeAPIKey, "draft-secret")); result.ErrorKind != "" || !result.Reachable || len(result.ModelIDs) != 1 {
		t.Fatalf("draft key result=%#v", result)
	}
	wantAuth = ""
	if result := service.TestServer(unsaved(server.URL+"/v1", config.AuthenticationModeNone, "ignored-draft")); result.ErrorKind != "" || !result.Reachable {
		t.Fatalf("no-auth result=%#v", result)
	}
	if source.requested != "" {
		t.Fatal("unsaved server read a saved connection")
	}
}

func TestInvalidServersStayLocal(t *testing.T) {
	client := inference.NewWithHTTPClient(&http.Client{Transport: metadataLogTransport(func(_ *http.Request) (*http.Response, error) {
		t.Fatal("invalid server reached the network")
		return nil, nil
	})})
	for name, change := range map[string]func(*ServerTestRequest){
		"unencrypted without consent": func(r *ServerTestRequest) { r.Details.BaseURL = "http://example.test/v1" },
		"padded key":                  func(r *ServerTestRequest) { r.CredentialDraft = " fixture-key\t" },
		"oversized key":               func(r *ServerTestRequest) { r.CredentialDraft = strings.Repeat("k", settings.MaxAPIKeyBytes+1) },
		"local model":                 func(r *ServerTestRequest) { r.Details = savedconnection.Details{ManagedInstanceID: "local"} },
		"no feature":                  func(r *ServerTestRequest) { r.Purpose = "" },
	} {
		t.Run(name, func(t *testing.T) {
			request := unsaved("https://example.test/v1", config.AuthenticationModeAPIKey, "fixture-key")
			change(&request)
			if result := NewService(client, nil, nil).TestServer(request); result.ErrorKind != ConnectionErrorInvalidSettings || result.Reachable {
				t.Fatalf("result=%+v", result)
			}
		})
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
	service := NewService(inference.NewWithHTTPClient(server.Client()), source, nil)
	result := service.TestSavedConnection("inactive")
	if !result.Reachable || result.ErrorKind != "" || source.requested != "inactive" || requests != 1 {
		t.Fatalf("saved metadata result=%#v requests=%d", result, requests)
	}
	wantAuth = ""
	source.connection.Details.AuthenticationMode = config.AuthenticationModeNone
	if result := service.TestSavedConnection("inactive-no-auth"); !result.Reachable || requests != 2 {
		t.Fatal("no-auth saved metadata failed")
	}
	source.connection.Details.AuthenticationMode = config.AuthenticationModeAPIKey
	source.err = credential.ErrNotFound
	result = service.TestSavedConnection("missing-key")
	if result.ErrorKind != ConnectionErrorCredentialMissing || requests != 2 {
		t.Fatal("missing saved credential sent a request")
	}
	source.err = settings.ErrManagedUnavailable
	result = service.TestSavedConnection("stopped-local-instance")
	if result.ErrorKind != "runtime_unavailable" || result.Reachable || requests != 2 {
		t.Fatal("stopped runtime was treated as a key failure or sent a request")
	}
}
