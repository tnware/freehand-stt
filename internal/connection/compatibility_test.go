package connection

import (
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"

	"github.com/tnware/freehand-stt/internal/config"
	"github.com/tnware/freehand-stt/internal/savedconnection"
	"go.tnw.sh/freehand/compatibility"
	"go.tnw.sh/freehand/inference"
)

func TestProfileProbesRemainMetadataOnlyAndRejectPlannedSelections(t *testing.T) {
	calls := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		if r.Method != "GET" || r.URL.Path != "/v1/models" {
			t.Error("probe invoked non-metadata endpoint")
		}
		w.Header().Set("Content-Type", "application/json")
		w.Write([]byte(`{"data":[]}`))
	}))
	defer server.Close()
	service := NewService(inference.New(), nil, nil)
	for purpose, profile := range map[savedconnection.Purpose]compatibility.ID{
		savedconnection.Transcription: compatibility.Speaches,
		savedconnection.Cleanup:       compatibility.LlamaCPP,
		savedconnection.Speech:        compatibility.VLLMOmni,
	} {
		check := func(profile compatibility.ID) ConnectionResult {
			return service.TestServer(ServerTestRequest{Purpose: purpose, Details: savedconnection.Details{CompatibilityProfile: profile, BaseURL: server.URL + "/v1", AllowInsecureHTTP: true, AuthenticationMode: config.AuthenticationModeNone}})
		}
		if result := check(profile); result.ErrorKind != "" || !result.Reachable {
			t.Fatalf("%s: enabled profile failed metadata: %#v", purpose, result)
		}
		if result := check(compatibility.LocalAI); result.ErrorKind != ConnectionErrorInvalidSettings || result.Reachable {
			t.Fatalf("%s: planned profile reached network: %#v", purpose, result)
		}
	}
	if calls != 3 {
		t.Fatalf("metadata request count=%d", calls)
	}
}

func TestWhisperCPPUsesOnlyHealthAndPreservesCustomPrefix(t *testing.T) {
	for _, custom := range []string{"", "/ready"} {
		calls := 0
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			calls++
			path := "/proxy/health"
			if custom != "" {
				path = "/proxy/ready"
			}
			if r.Method != "GET" || r.URL.Path != path {
				t.Errorf("unexpected probe %s %s", r.Method, r.URL.Path)
			}
			w.Write([]byte(`{"status":"ok"}`))
		}))
		result := NewService(inference.New(), nil, nil).TestServer(ServerTestRequest{Purpose: savedconnection.Voice, Details: savedconnection.Details{CompatibilityProfile: compatibility.WhisperCPP, BaseURL: server.URL + "/proxy", HealthPath: custom, AllowInsecureHTTP: true, AuthenticationMode: config.AuthenticationModeNone}})
		server.Close()
		if calls != 1 || result.ErrorKind != "" || result.Probe != ConnectionProbeHealth || len(result.ModelIDs) != 0 {
			t.Fatalf("calls=%d result=%+v", calls, result)
		}
	}
}

func TestNeMoCheckListsEveryModelWithItsCapability(t *testing.T) {
	calls := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		if r.Method != "GET" {
			t.Error("metadata invoked inference")
		}
		switch r.URL.Path {
		case "/v1/models":
			w.Write([]byte(`{"data":[{"id":"asr","capability":"transcription"},{"id":"magpietts","capability":"speech"}]}`))
		case "/health":
			w.Write([]byte(`{"status":"ok","version":"0.1.0"}`))
		default:
			t.Errorf("unexpected metadata path %s", r.URL.Path)
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer server.Close()
	source := &savedSourceFake{connection: savedconnection.Connection{ID: "combined", Uses: []savedconnection.Purpose{savedconnection.Voice, savedconnection.Transcription, savedconnection.Speech}, Details: savedconnection.Details{BaseURL: server.URL + "/v1", CompatibilityProfile: compatibility.NeMoSpeechV1, AllowInsecureHTTP: true, AuthenticationMode: config.AuthenticationModeNone}}}
	all := NewService(inference.New(), source, nil).TestSavedConnection("combined")
	if all.ErrorKind != "" || !slices.Equal(all.ModelIDs, []string{"asr", "magpietts"}) || len(all.Models) != 2 || all.ServerVersion != "0.1.0" || calls != 2 {
		t.Fatalf("combined catalog=%+v", all)
	}
}
