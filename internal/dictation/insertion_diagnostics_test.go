package dictation

import (
	"context"
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/tnware/freehand-stt/internal/config"
	"github.com/tnware/freehand-stt/internal/insertion"
	"go.tnw.sh/freehand/inference"
)

type diagnosticPlatform struct {
	platFake
	captureErr, validationErr, sendErr error
}

func (p *diagnosticPlatform) CaptureTarget() (insertion.Target, error) {
	if p.captureErr != nil {
		return insertion.Target{}, p.captureErr
	}
	return validTarget(), nil
}
func (p *diagnosticPlatform) Foreground() (insertion.Target, error) {
	return validTarget(), p.validationErr
}
func (p *diagnosticPlatform) InsertUnicode(ctx context.Context, target insertion.Target, text string) error {
	p.platFake.InsertUnicode(ctx, target, text)
	return p.sendErr
}
func diagnosticRecorder(p *diagnosticPlatform, manual bool, body *string, edits ...func(*config.Settings)) *testRecorder {
	cfg := config.Default()
	cfg.BaseURL = "https://stt.example/v1"
	cfg.Model = "speech"
	cfg.AuthenticationMode = config.AuthenticationModeNone
	cfg.AutoInsert = !manual
	cfg.VADEnabled = false
	cfg.SilenceSplitting = false
	cfg.AutoStopEnabled = false
	cfg.PostProcessing.Enabled = false
	for _, edit := range edits {
		edit(&cfg)
	}
	client := inference.NewWithHTTPClient(&http.Client{Transport: processingTransport(func(*http.Request) (*http.Response, error) {
		return &http.Response{StatusCode: 200, Header: make(http.Header), Body: io.NopCloser(strings.NewReader(*body))}, nil
	})})
	return New(capFake{}, p, client, nil, staticSettings{value: cfg}, nil)
}

func TestRecorderInsertionDiagnosticDelivery(t *testing.T) {
	for _, mode := range []string{"capture", "validate", "send", "field-send", "raw-capture", "own-window", "raw-validate", "raw-send", "manual"} {
		t.Run(mode, func(t *testing.T) {
			p := &diagnosticPlatform{}
			reason := insertion.NewRejection(insertion.Capture, "value_not_settable")
			want := insertion.CopyRequiredMessage(reason)
			switch mode {
			case "capture", "manual":
				p.captureErr = reason
			case "own-window":
				p.captureErr = insertion.NewRejection(insertion.Capture, "self_target")
				want, _ = insertion.NoFieldMessage(p.captureErr)
			case "validate":
				p.validationErr = insertion.NewRejection(insertion.Validate, "focused_element_changed")
				want = insertion.CopyRequiredMessage(p.validationErr)
			case "send":
				p.sendErr = insertion.NewRejection(insertion.Send, "modifiers_held")
				want = insertion.CopyRequiredMessage(p.sendErr)
			case "field-send":
				p.sendErr = insertion.NewRejection(insertion.Send, "focused_element_changed")
				want = "Focus moved away from the original target. Copy the transcript and paste it where you want it. Check the target for any text already inserted before pasting."
			default:
				raw := errors.New("private AX app identity and field text")
				if mode == "raw-capture" {
					p.captureErr = raw
					want, _ = insertion.NoFieldMessage(raw)
				} else if mode == "raw-validate" {
					p.validationErr = raw
				} else {
					p.sendErr = raw
				}
				if mode != "raw-capture" {
					want = insertion.CopyRequiredMessage(raw)
				}
			}
			if mode == "manual" {
				want = "Transcript ready to copy"
			}
			body := `{"text":"test transcript"}`
			c := diagnosticRecorder(p, mode == "manual", &body)
			defer c.close()
			if err := c.StartWithMode(RecordingHold); err != nil {
				t.Fatal(err)
			}
			err := c.Stop()
			if mode == "manual" {
				if err != nil {
					t.Fatal(err)
				}
			} else if !errors.Is(err, insertion.ErrCopyRequired) {
				t.Fatalf("sentinel: %v", err)
			}
			s := c.Status()
			if !s.CanCopy || s.Message != want || s.Transcript != "test transcript" || p.copies != 0 {
				t.Fatalf("status=%+v copies=%d", s, p.copies)
			}
			// With nowhere to type, Copy is the ordinary way to finish.
			nowhere := mode == "raw-capture" || mode == "own-window"
			if s.CopyExpected != (mode == "manual" || nowhere) || s.Attention != nowhere {
				t.Fatalf("copy expected=%t", s.CopyExpected)
			}
			c.mu.Lock()
			retained := len(c.targets)
			c.mu.Unlock()
			if retained != 0 {
				t.Fatal("delivery retained capture reason/target")
			}
			if mode == "validate" || mode == "field-send" {
				wantInserts := 0
				if mode == "field-send" {
					wantInserts = 1
				}
				if p.inserts != wantInserts || c.pending != "test transcript" {
					t.Fatal("field change retried insertion or lost the recoverable transcript")
				}
				// Stopping again must not replay the failed/possibly partial delivery.
				_ = c.Stop()
				if p.inserts != wantInserts || p.copies != 0 {
					t.Fatal("field change recovery automatically replayed or copied text")
				}
			}
			// A subsequent healthy run must never inherit an earlier capture rejection.
			p.captureErr = nil
			p.validationErr = nil
			p.sendErr = nil
			if err := c.StartWithMode(RecordingHold); err != nil {
				t.Fatal(err)
			}
			if err := c.Stop(); err != nil {
				t.Fatal(err)
			}
			if mode != "manual" && (c.Status().CanCopy || c.Status().Message != "") {
				t.Fatalf("stale reason: %+v", c.Status())
			}
		})
	}
}

// A result waiting for Copy still says that it was not cleaned up.
func TestCopyResultReportsSkippedCleanup(t *testing.T) {
	for _, manual := range []bool{true, false} {
		body := `{"text":"test transcript"}`
		p := &diagnosticPlatform{captureErr: errors.New("no field")}
		c := diagnosticRecorder(p, manual, &body, func(cfg *config.Settings) {
			cfg.PostProcessing.Enabled = true
			cfg.PostProcessing.BaseURL = "https://cleanup.example/v1"
			cfg.PostProcessing.Model = "cleanup"
		})
		_ = c.StartWithMode(RecordingHold)
		_ = c.Stop()
		s := c.Status()
		c.close()
		if s.Transcript != "test transcript" || !s.CanCopy || !s.CopyExpected || !s.Attention || !strings.Contains(s.Message, CleanupUnavailableMessage) {
			t.Fatalf("manual=%t status=%+v", manual, s)
		}
		if nowhere, _ := insertion.NoFieldMessage(p.captureErr); strings.Contains(s.Message, nowhere) == manual {
			t.Fatalf("manual=%t message=%q", manual, s.Message)
		}
	}
}
