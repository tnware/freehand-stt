package dictation

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/tnware/freehand-stt/internal/audio"
	"github.com/tnware/freehand-stt/internal/config"
	"github.com/tnware/freehand-stt/internal/history"
	"github.com/tnware/freehand-stt/internal/insertion"
	"github.com/tnware/freehand-stt/internal/testwait"
	"go.tnw.sh/freehand/realtime"
)

func TestRecorderLiveTypingLifecycle(t *testing.T) {
	for _, mode := range []string{"stop", "cancel", "disconnect", "server-error", "conflict", "legacy", "manual", "disabled", "queued-disconnect", "queued-conflict", "stop-disconnect", "stop-conflict", "words", "words-disconnect", "away"} {
		t.Run(mode, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				conn, err := websocket.Accept(w, r, nil)
				if err != nil {
					return
				}
				defer conn.CloseNow()
				ctx, cancel := context.WithTimeout(r.Context(), testwait.Limit)
				defer cancel()
				send := func(s string) { _ = conn.Write(ctx, websocket.MessageText, []byte(s)) }
				send(`{"type":"session.created","session":{"model":"fixture"}}`)
				if _, _, err = conn.Read(ctx); err != nil {
					return
				}
				send(`{"type":"session.updated"}`)
				frames := 0
				for {
					kind, b, err := conn.Read(ctx)
					if err != nil {
						return
					}
					if kind == websocket.MessageBinary {
						frames++
						if frames == 1 && strings.HasPrefix(mode, "words") {
							for _, delta := range []string{"Fir", "st", ". Sec"} {
								send(`{"type":"conversation.item.input_audio_transcription.delta","delta":"` + delta + `"}`)
							}
						} else if frames == 1 {
							event := `{"type":"conversation.item.input_audio_transcription.completed","event_id":"one","transcript":"First."}`
							if mode == "legacy" {
								event = strings.Replace(event, `"event_id":"one",`, "", 1)
							}
							send(event)
						} else {
							if mode == "conflict" || mode == "queued-conflict" {
								send(`{"type":"conversation.item.input_audio_transcription.completed","event_id":"one","transcript":"Unsafe replacement."}`)
							}
							if mode == "server-error" {
								send(`{"type":"error","error":{"message":"private server error"}}`)
							}
							return
						}
					} else if strings.Contains(string(b), "input_audio_buffer.commit") {
						final := "Second."
						if mode == "words" {
							final = "First. Second."
						}
						send(`{"type":"conversation.item.input_audio_transcription.completed","event_id":"two","transcript":"` + final + `"}`)
						if mode == "stop-conflict" {
							send(`{"type":"conversation.item.input_audio_transcription.completed","event_id":"two","transcript":"Unsafe replacement."}`)
						}
						if strings.HasPrefix(mode, "stop-") {
							return
						}
						send(`{"type":"input_audio_buffer.committed"}`)
						return
					}
				}
			}))
			defer server.Close()
			cfg := config.Default()
			cfg.HistoryEnabled = true
			cfg.LiveInsert = mode != "disabled"
			cfg.AutoInsert = mode != "manual"
			cfg.PostProcessing.Enabled = false
			cfg.VoiceTranscription.AllowInsecureHTTP = true
			cfg.VoiceTranscription.Realtime = true
			cfg.VoiceTranscription.CompatibilityProfile = "nemo-speech-v1"
			cfg.VoiceTranscription.ModelProfile = "nemotron-3.5-streaming"
			cfg.VoiceTranscription.BaseURL = server.URL + "/v1"
			cfg.VoiceTranscription.Model = "fixture"
			capture := &liveCaptureFixture{}
			p := &segmentFixture{sends: make(chan string, 10)}
			queued := strings.HasPrefix(mode, "queued-")
			if strings.HasPrefix(mode, "stop-") {
				p.block = make(chan struct{})
			}
			if queued {
				p.foregroundEntered = make(chan struct{}, 1)
				p.foregroundRelease = make(chan struct{})
			}
			released := false
			defer func() {
				if queued && !released {
					close(p.foregroundRelease)
				}
			}()
			updates := make(chan Status, 100)
			c := New(capture, p, nil, nil, liveSettingsFixture{cfg}, func(s Status) { updates <- s })
			defer c.close()
			if err := c.Start(); err != nil {
				t.Fatal(err)
			}
			if !capture.writePCM(make([]byte, audio.VADFrameBytes)) {
				t.Fatal("audio refused")
			}
			waitStatus := func(want func(Status) bool) Status {
				t.Helper()
				timer := time.NewTimer(testwait.Limit)
				defer timer.Stop()
				for {
					select {
					case s := <-updates:
						if want(s) {
							return s
						}
					case <-timer.C:
						t.Fatal("status timeout")
						return Status{}
					}
				}
			}
			typed := func() string {
				p.mu.Lock()
				defer p.mu.Unlock()
				return strings.Join(p.parts, "")
			}
			if strings.HasPrefix(mode, "words") {
				for text := ""; text != "First. Sec"; {
					text += awaitSend(t, p)
				}
				if mode == "words" {
					if err := c.Stop(); err != nil {
						t.Fatal(err)
					}
					if s := c.Status(); s.Transcript != "First. Second." || typed() != s.Transcript+" " || len(p.ones) != 0 {
						t.Fatalf("typed=%q one-shot=%v %+v", typed(), p.ones, s)
					}
					return
				}
				if !capture.writePCM(make([]byte, audio.VADFrameBytes)) {
					t.Fatal("audio refused")
				}
				s := waitStatus(func(s Status) bool { return s.State == Failed })
				if s.Transcript != "First. Sec" || !s.CanCopy || typed() != s.Transcript {
					t.Fatalf("typed=%q %+v", typed(), s)
				}
				return
			}
			waitStatus(func(s Status) bool { return s.LiveFinal == "First." })
			live := mode != "legacy" && mode != "manual" && mode != "disabled"
			if queued {
				select {
				case <-p.foregroundEntered:
				case <-time.After(testwait.Limit):
					t.Fatal("validation did not start")
				}
			}
			if live && !queued {
				if got := awaitSend(t, p); got != "First." {
					t.Fatal(got)
				}
			}
			switch mode {
			case "stop-disconnect", "stop-conflict":
				failure, ok := errors.AsType[*realtime.Error](c.Stop())
				if !ok {
					t.Fatal("stop did not return the realtime failure")
				}
				s := c.Status()
				if s.Transcript != "First. Second." || !s.CanCopy || !strings.Contains(s.Message, "has not been removed") {
					t.Fatalf("%+v", s)
				}
				if strings.Contains(s.Message, failure.Kind+": ") {
					t.Fatal("copy recovery exposed the stop error classification")
				}
			case "away":
				p.away.Store(true)
				if err := c.Stop(); !errors.Is(err, insertion.ErrCopyRequired) {
					t.Fatal(err)
				}
				if s := c.Status(); s.Transcript != "First. Second." || !s.CanCopy {
					t.Fatalf("%+v", s)
				}
				if entries := c.History(); len(entries) != 1 || entries[0].Outcome != history.HistoryPartlyTyped {
					t.Fatalf("history does not say the text was partly typed: %+v", entries)
				}
			case "cancel":
				if err := c.Cancel(); err != nil {
					t.Fatal(err)
				}
				s := c.Status()
				if s.State != Idle || !s.Attention || s.Transcript != "First." || !s.CanCopy {
					t.Fatalf("%+v", s)
				}
			case "disconnect", "server-error", "conflict", "queued-disconnect", "queued-conflict":
				if !capture.writePCM(make([]byte, audio.VADFrameBytes)) {
					t.Fatal("audio refused")
				}
				if queued {
					waitStatus(func(s Status) bool { return strings.Contains(s.Message, "Live typing stopped") })
					close(p.foregroundRelease)
					released = true
				}
				s := waitStatus(func(s Status) bool { return s.State == Failed })
				if s.Transcript != "First." || !s.CanCopy || !strings.Contains(s.Message, "has not been removed") {
					t.Fatalf("%+v", s)
				}
				if mode == "server-error" && (strings.Contains(s.Message, realtime.KindResponse+": ") || strings.Contains(s.Message, "private server error")) {
					t.Fatal("copy recovery exposed an internal classification or server text")
				}
			default:
				if err := c.Stop(); err != nil {
					t.Fatal(err)
				}
				s := c.Status()
				if s.Transcript != "First. Second." {
					t.Fatalf("%+v", s)
				}
				if mode == "manual" && !s.CanCopy {
					t.Fatal("manual transcript lost")
				}
			}
			_ = c.Stop()
			p.mu.Lock()
			defer p.mu.Unlock()
			if p.copies != 0 {
				t.Fatal("automatic clipboard write")
			}
			if live {
				want := 1
				if queued {
					want = 0
				}
				if mode == "stop" {
					// The closing space may be a segment of its own.
					if strings.Join(p.parts, "") != "First. Second. " || len(p.ones) != 0 {
						t.Fatalf("parts=%q one-shot=%v", p.parts, p.ones)
					}
				} else if len(p.parts) != want || len(p.ones) != 0 {
					t.Fatalf("parts=%v one-shot=%v", p.parts, p.ones)
				}
			} else {
				want := 1
				if mode == "manual" {
					want = 0
				}
				if len(p.parts) != 0 || len(p.ones) != want {
					t.Fatalf("fallback parts=%v one-shot=%v", p.parts, p.ones)
				}
			}
		})
	}
}
