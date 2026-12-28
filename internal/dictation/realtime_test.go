package dictation

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/tnware/freehand-stt/internal/audio"
	"github.com/tnware/freehand-stt/internal/config"
	"github.com/tnware/freehand-stt/internal/failure"
	"github.com/tnware/freehand-stt/internal/testwait"
	"go.tnw.sh/freehand/compatibility"
	"go.tnw.sh/freehand/managedruntime"
	"go.tnw.sh/freehand/modelprofile"
	"go.tnw.sh/freehand/realtime"
)

type liveCaptureFixture struct {
	capFake
	mu   sync.Mutex
	sink audio.PCMStreamSink
}

func (c *liveCaptureFixture) StartStream(_ context.Context, _ string, _ int, sink audio.PCMStreamSink) (<-chan error, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.sink = sink
	return nil, nil
}

// Serialize the simulated callback with shutdown, matching native capture's
// device-stop-before-sink-close contract. Production callbacks remain lock-free.
func (c *liveCaptureFixture) writePCM(frame []byte) bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.sink != nil && c.sink.WritePCM(frame)
}
func (c *liveCaptureFixture) Stop(context.Context) (audio.Result, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.sink != nil {
		c.sink.Close()
		c.sink = nil
	}
	return audio.Result{}, nil
}
func (c *liveCaptureFixture) Cancel(ctx context.Context) error {
	_, err := c.Stop(ctx)
	return err
}

type liveSettingsFixture struct{ cfg config.Settings }

func (s liveSettingsFixture) Current() config.Settings { return s.cfg }
func TestRealtimeNeverDeliversPreviewAndCancellationDiscardsIt(t *testing.T) {
	for _, cancelRecording := range []bool{false, true} {
		name := "finalize"
		if cancelRecording {
			name = "cancel"
		}
		t.Run(name, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				conn, err := websocket.Accept(w, r, nil)
				if err != nil {
					return
				}
				defer conn.CloseNow()
				ctx, stop := context.WithTimeout(r.Context(), testwait.Limit)
				defer stop()
				send := func(text string) { _ = conn.Write(ctx, websocket.MessageText, []byte(text)) }
				send(`{"type":"session.created","session":{"model":"fixture"}}`)
				if _, _, err = conn.Read(ctx); err != nil {
					return
				}
				send(`{"type":"session.updated"}`)
				for {
					kind, b, err := conn.Read(ctx)
					if err != nil {
						return
					}
					if kind == websocket.MessageBinary {
						send(`{"type":"conversation.item.input_audio_transcription.delta","delta":"wrong preview"}`)
					} else if strings.Contains(string(b), "input_audio_buffer.commit") {
						send(`{"type":"conversation.item.input_audio_transcription.completed","transcript":"Correct final."}`)
						send(`{"type":"input_audio_buffer.committed"}`)
						return
					}
				}
			}))
			defer server.Close()
			cfg := config.Default()
			cfg.VoiceTranscription.AllowInsecureHTTP = true
			cfg.VoiceTranscription.Realtime = true
			cfg.VoiceTranscription.CompatibilityProfile = "nemo-speech-v1"
			cfg.VoiceTranscription.ModelProfile = "nemotron-3.5-streaming"
			cfg.VoiceTranscription.BaseURL = server.URL + "/v1"
			cfg.VoiceTranscription.Model = "fixture"
			cfg.AutoInsert = true
			capture := &liveCaptureFixture{}
			target := &platFake{}
			updates := make(chan Status, 20)
			c := New(capture, target, nil, nil, liveSettingsFixture{cfg}, func(s Status) { updates <- s })
			defer c.Cancel()
			if err := c.Start(); err != nil {
				t.Fatal(err)
			}
			if !capture.writePCM(make([]byte, audio.VADFrameBytes)) {
				t.Fatal("frame refused")
			}
			timeout := time.NewTimer(testwait.Limit)
			defer timeout.Stop()
			for {
				select {
				case s := <-updates:
					if s.LivePartial != "wrong preview" {
						continue
					}
					if s.Transcript != "" || s.CanCopy || target.inserts != 0 {
						t.Fatal("preview gained delivery authority")
					}
				case <-timeout.C:
					t.Fatal("live preview never arrived")
				}
				break
			}
			generation := c.Status().Generation
			if cancelRecording {
				if err := c.Cancel(); err != nil {
					t.Fatal(err)
				}
				c.publishLive(generation, realtime.Update{Partial: "late preview"})
				if c.Status().LivePartial != "" || target.inserts != 0 || len(c.History()) != 0 {
					t.Fatal("cancel retained or delivered preview")
				}
			} else {
				if err := c.Stop(); err != nil {
					t.Fatal(err)
				}
				if target.inserts != 1 || target.lastInsert != "Correct final. " {
					t.Fatal("final did not replace provisional text for delivery")
				}
			}
		})
	}
}

// The microphone never opened, so it must not take the blame for the server.
func TestRealtimeRefusalIsNotAMicrophoneFailure(t *testing.T) {
	server := httptest.NewServer(http.NotFoundHandler())
	defer server.Close()
	cfg := config.Default()
	cfg.VoiceTranscription.AllowInsecureHTTP = true
	cfg.VoiceTranscription.Realtime = true
	cfg.VoiceTranscription.CompatibilityProfile = "nemo-speech-v1"
	cfg.VoiceTranscription.ModelProfile = "nemotron-3.5-streaming"
	cfg.VoiceTranscription.BaseURL = server.URL + "/v1"
	cfg.VoiceTranscription.Model = "fixture"
	c := New(&liveCaptureFixture{}, &platFake{}, nil, nil, liveSettingsFixture{cfg}, nil)
	defer c.Cancel()
	refused, ok := errors.AsType[*realtime.Error](c.Start())
	if !ok || refused.Kind != realtime.KindHTTP || refused.Status != http.StatusNotFound {
		t.Fatal("recording did not return the server's HTTP refusal")
	}
	if s := c.Status(); s.State != Failed || s.Failure != (failure.Failure{Source: failure.Live, Kind: realtime.KindHTTP, HTTPStatus: http.StatusNotFound}) {
		t.Fatalf("status = %+v", s)
	}
}

// Voice keeps its completed-transcription preferences when live mode is on.
// They must neither block a live session nor reach the server.
func TestRealtimeStartsWithSavedCompletedPreferences(t *testing.T) {
	for _, tc := range []struct {
		name          string
		backend       compatibility.ID
		profile       modelprofile.ID
		savedLanguage string
		wantLanguage  string
	}{
		{"Qwen on vLLM", compatibility.VLLM, modelprofile.Qwen3ASR, "en", ""},
		{"Voxtral on vLLM", compatibility.VLLM, modelprofile.VoxtralRealtime, "auto", ""},
		{"Voxtral on llama.cpp", compatibility.LlamaCPP, modelprofile.VoxtralRealtime, "auto", ""},
		{"Nemotron on NeMo", compatibility.NeMoSpeechV1, modelprofile.Nemotron35, "en-US", "en-US"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			voice := config.Default().VoiceTranscription
			voice.Realtime = true
			voice.CompatibilityProfile, voice.ModelProfile = tc.backend, tc.profile
			voice.BaseURL, voice.Model = "https://speech.example/v1", "fixture"
			voice.AuthenticationMode = config.AuthenticationModeNone
			voice.Language = tc.savedLanguage
			switch tc.profile {
			case modelprofile.Qwen3ASR:
				voice.TranscriptionOptions.Prompt = "Saved context"
				voice.TranscriptionOptions.TemperatureOverride = true
				voice.TranscriptionOptions.Temperature = 0.4
			case modelprofile.Nemotron35:
				voice.TranscriptionOptions.NeMo.ProfanityFilter = true
			}
			if err := config.ValidateVoiceRecording(voice); err != nil {
				t.Fatalf("fixture is not a recordable Voice selection: %v", err)
			}
			options, err := realtimeOptions(voice, nil)
			if err != nil {
				t.Fatal(err)
			}
			if err := options.Validate(""); err != nil {
				t.Fatalf("live session refused: %v", err)
			}
			if options.Language != tc.wantLanguage || options.TranscriptionOptions.NeMo != voice.TranscriptionOptions.NeMo {
				t.Fatalf("live settings changed: language %q, NeMo %+v", options.Language, options.TranscriptionOptions.NeMo)
			}
			if tc.backend == compatibility.VLLM {
				return
			}
			voice.ManagedInstanceID = "local"
			if _, err := realtimeOptions(voice, nil); err == nil {
				t.Fatal("managed recording fell back to manual transport")
			}
			i := managedruntime.Instance{ID: "local", Name: "Voice", Provider: managedruntime.NeMoSpeechCPP, Model: "nemotron-3.5"}
			if tc.backend == compatibility.LlamaCPP {
				i.Provider, i.Model = managedruntime.LlamaCPP, "voxtral-mini-realtime"
			}
			c, err := managedruntime.QualifyInstance(i, compatibility.Realtime)
			if err != nil {
				t.Fatal(err)
			}
			ep := managedruntime.ResolvedEndpoint{InstanceID: i.ID, Provider: i.Provider, CatalogModel: i.Model, Generation: 1, Contract: c, BaseURL: "http://127.0.0.1:1234/v1", Model: "server-model"}
			voice.Headers = map[string]string{"Private": "secret"}
			voice.AuthenticationMode = config.AuthenticationModeAPIKey
			managed, err := realtimeOptions(voice, &ep)
			if err != nil || managed.Validate("") != nil || managed.BaseURL != ep.BaseURL || managed.Model != ep.Model || len(managed.Headers) != 0 || managed.AuthenticationMode != realtime.AuthenticationModeNone || managed.Language != options.Language || managed.TranscriptionOptions != options.TranscriptionOptions {
				t.Fatal("managed session lost task options or reused manual transport", err)
			}
		})
	}
}
