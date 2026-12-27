package inferenceintegration_test

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/tnware/freehand-stt/internal/history"
	"github.com/tnware/freehand-stt/internal/testwait"
	"go.tnw.sh/freehand/inference"
)

const securityKey = "sk-reflection-canary-7f26"
const securityPayload = "private-audio-or-text-canary"
const securityBase = "https://inference.invalid/v1"

type securityTransport func(*http.Request) (*http.Response, error)

func (f securityTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

// Inject only the transport: redirect denial remains owned by the library,
// rather than a test-authored CheckRedirect that could hide a regression.
func securityClient(t *testing.T, status int, headers http.Header, body string, inspect func(*http.Request)) *inference.Client {
	t.Helper()
	client := inference.NewWithHTTPClient(&http.Client{Transport: securityTransport(func(r *http.Request) (*http.Response, error) {
		if inspect != nil {
			inspect(r)
		}
		if r.Body != nil {
			_, err := io.Copy(io.Discard, r.Body)
			_ = r.Body.Close()
			if err != nil {
				return nil, err
			}
		}
		return &http.Response{StatusCode: status, Header: headers.Clone(), Body: io.NopCloser(strings.NewReader(body)), Request: r}, nil
	}), Timeout: testwait.Limit})
	return client
}

func securityCall(ctx context.Context, client *inference.Client, route, key string, delta func(string)) (any, error) {
	switch route {
	case "stt":
		return client.Transcribe(ctx, inference.TranscriptionRequest{Endpoint: inference.Endpoint{BaseURL: securityBase, AllowInsecureHTTP: true, APIKey: key, Headers: nil}, Model: "model", Language: "", WAV: []byte(securityPayload)})
	case "chat":
		return client.ChatCompletion(ctx, inference.ChatRequest{Endpoint: inference.Endpoint{BaseURL: securityBase, AllowInsecureHTTP: true, APIKey: key, Headers: nil}, Model: "model", SystemPrompt: "instruction", UserPrompt: securityPayload})
	case "file", "sse", "buffered":
		return client.TranscribeFile(ctx, inference.FileTranscriptionRequest{Endpoint: inference.Endpoint{BaseURL: securityBase, AllowInsecureHTTP: true, APIKey: key, Headers: nil}, Model: "model", Language: "", Filename: "audio.wav", Size: int64(len(securityPayload)), Reader: strings.NewReader(securityPayload), Stream: route != "file", Callbacks: inference.FileTranscriptionCallbacks{Delta: delta}})
	case "tts":
		return client.SynthesizeSpeech(ctx, inference.SpeechRequest{Endpoint: inference.Endpoint{BaseURL: securityBase, AllowInsecureHTTP: true, APIKey: key, Headers: nil}, Model: "model", Voice: "voice", Input: securityPayload, Speed: 1})
	case "models", "health":
		health := ""
		if route == "health" {
			health = "health"
		}
		result := client.TestMetadata(ctx, inference.MetadataRequest{Endpoint: inference.Endpoint{BaseURL: securityBase, AllowInsecureHTTP: true, APIKey: key, Headers: nil}, HealthPath: health, Model: "model"})
		if result.ErrorKind != "" {
			return result, &inference.Error{Kind: result.ErrorKind, Status: result.HTTPStatus}
		}
		return result, nil
	default:
		panic("unknown test route")
	}
}

func assertNoCredential(t *testing.T, value any, key string) {
	t.Helper()
	encoded, err := json.Marshal(value)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(encoded), key) {
		t.Fatal("credential escaped inference boundary")
	}
}

func metadataPayload(value string) map[string]any {
	return map[string]any{
		"text": "useful transcript", "id": value, "request_id": value,
		"model": value, "provider": value, "service_tier": value, "system_fingerprint": value,
		"language": value, "languages": []any{value, map[string]any{"code": value}, "en"},
		"usage":   map[string]any{"type": value, "input_tokens": 12},
		"timings": map[string]any{"prompt_ms": 25}, "duration": 1.5,
		"choices": []any{map[string]any{"message": map[string]any{"content": "useful transcript"}, "finish_reason": value}},
	}
}

func responseForRoute(t *testing.T, route string, payload map[string]any) (http.Header, string) {
	t.Helper()
	headers := http.Header{"Content-Type": {"application/json"}}
	if route == "sse" || route == "buffered" {
		payload["type"] = "transcript.text.done"
	}
	encoded, err := json.Marshal(payload)
	if err != nil {
		t.Fatal(err)
	}
	body := string(encoded)
	if route == "sse" || route == "buffered" {
		body = "data: {\"type\":\"transcript.text.delta\",\"delta\":\"useful \"}\n\ndata: " + body + "\n\ndata: [DONE]\n\n"
		if route == "sse" {
			headers.Set("Content-Type", "text/event-stream")
		} else {
			encoded, err = json.Marshal(map[string]string{"text": body})
			if err != nil {
				t.Fatal(err)
			}
			body = string(encoded)
		}
	}
	return headers, body
}

func TestInferenceSanitizesSuccessfulMetadataBeforeHistoryDTO(t *testing.T) {
	for _, route := range []string{"stt", "chat", "file", "sse", "buffered"} {
		for _, reflection := range []struct{ name, key, value string }{
			{"literal", securityKey, "prefix-" + securityKey + "-" + securityKey},
			// The old 512-byte truncation would retain a credential prefix.
			{"straddles-bound", securityKey, strings.Repeat("x", 505) + securityKey},
			{"long-key", strings.Repeat("K", 600), strings.Repeat("K", 600)},
			{"short-key", "~", "prefix~suffix"},
		} {
			t.Run(route+"/"+reflection.name, func(t *testing.T) {
				headers, body := responseForRoute(t, route, metadataPayload(reflection.value))
				headers.Set("X-Request-Id", reflection.value)
				client := securityClient(t, 200, headers, body, nil)
				var deltas strings.Builder
				result, err := securityCall(context.Background(), client, route, reflection.key, func(s string) { deltas.WriteString(s) })
				if err != nil {
					t.Fatal(err)
				}
				var text string
				var metadata inference.ResponseMetadata
				switch value := result.(type) {
				case inference.TranscriptionResult:
					text, metadata = value.Text, value.Metadata
				case inference.ChatCompletionResult:
					text, metadata = value.Text, value.Metadata
				}
				if text != "useful transcript" || metadata.Usage.InputTokens == nil || *metadata.Usage.InputTokens != 12 || metadata.Performance.PromptMilliseconds == nil || *metadata.Performance.PromptMilliseconds != 25 || metadata.RequestCount != 1 || metadata.UsageReportCount != 1 {
					t.Fatal("sanitization lost valid text or benign metrics")
				}
				if metadata.RequestID != "" || metadata.ResponseID != "" || metadata.EffectiveModel != "" || metadata.Provider != "" || metadata.ServiceTier != "" || metadata.SystemFingerprint != "" || metadata.FinishReason != "" || metadata.Usage.Type != "" {
					t.Fatal("reflected metadata was not removed in full")
				}
				if route != "chat" && !reflect.DeepEqual(metadata.DetectedLanguages, []string{"en"}) {
					t.Fatal("language sanitization lost benign entry or retained reflected entry")
				}
				if (route == "sse" || route == "buffered") && deltas.String() != "useful " {
					t.Fatal("metadata sanitization changed progressive text")
				}
				assertNoCredential(t, result, reflection.key)
				store := history.NewStore(true, nil)
				defer store.Close()
				details := history.HistoryRunDetails{Transcription: history.NewResponseDetails(metadata)}
				if route == "chat" {
					details.Transcription = nil
					details.Processing.Response = history.NewResponseDetails(metadata)
				}
				if store.Begin(text, history.HistoryTranscribed, false, time.Unix(1, 0), details) == 0 {
					t.Fatal("history did not retain valid result")
				}
				dto := history.NewService(store, history.DetailsWindow{}).TranscriptHistory()
				if len(dto) != 1 || dto[0].RawText != text {
					t.Fatal("history renderer DTO lost useful transcript")
				}
				assertNoCredential(t, dto, reflection.key)
			})
		}
	}
}
