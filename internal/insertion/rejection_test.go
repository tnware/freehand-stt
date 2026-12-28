package insertion

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"testing"
)

// The explanation may differ, but what it claims must be true: a move only when
// one was confirmed, and nothing typed only when nothing was sent.
func TestExplanationClaimsOnlyWhatIsKnown(t *testing.T) {
	moved := CopyRequiredMessage(NewRejection(Send, "target_changed"))
	movedFirst := CopyRequiredMessage(Unsent(NewRejection(Send, "target_changed")))
	if moved == movedFirst {
		t.Fatal("a move during typing reads like one before it")
	}
	for _, stage := range []Stage{Validate, Send} {
		for _, reason := range []string{"focused_element_changed", "focused_window_changed", "process_changed"} {
			err := NewRejection(stage, reason)
			if got := CopyRequiredMessage(fmt.Errorf("private wrapper: %w", err)); got != moved {
				t.Fatalf("%s %s: message=%q", stage, reason, got)
			}
			if got := CopyRequiredMessage(fmt.Errorf("private wrapper: %w", Unsent(err))); got != movedFirst {
				t.Fatalf("%s %s before typing: message=%q", stage, reason, got)
			}
			if !errors.Is(err, ErrCopyRequired) || !strings.Contains(err.Error(), reason) {
				t.Fatal("lost bounded diagnostic or recovery sentinel")
			}
		}
	}
	for _, reason := range []string{"focused_element_unavailable", "focused_element__unsupported", "focused_element__no_value", "focused_element__cannot_complete", "target_unavailable", "modifiers_held", "unknown"} {
		for _, err := range []error{NewRejection(Validate, reason), Unsent(NewRejection(Validate, reason))} {
			if got := CopyRequiredMessage(err); got == moved || got == movedFirst {
				t.Fatalf("%s was called a move", reason)
			}
		}
	}
}

type rejectingPlatform struct {
	fake
	foregroundErr, sendErr error
}

func (f *rejectingPlatform) Foreground() (Target, error) { return f.target, f.foregroundErr }
func (f *rejectingPlatform) InsertUnicode(context.Context, Target, string) error {
	f.inserts++
	return f.sendErr
}

func TestBoundedRejectionSurvivesPolicy(t *testing.T) {
	want := Target{DarwinToken: 1, ProcessID: 42, ProcessCreationTime: 99}
	for _, stage := range []Stage{Capture, Validate, Send} {
		err := NewRejection(stage, "value_not_settable")
		if !errors.Is(err, ErrCopyRequired) {
			t.Fatal("lost sentinel")
		}
		expected := CopyRequiredMessage(err)
		if !strings.Contains(expected, string(stage)+": value_not_settable") {
			t.Fatalf("lost the bounded diagnostic: %q", expected)
		}
		if got := CopyRequiredMessage(fmt.Errorf("private wrapper: %w", err)); got != expected {
			t.Fatalf("message=%q", got)
		}
		if stage == Capture {
			continue
		}
		p := &rejectingPlatform{fake: fake{target: want}}
		if stage == Validate {
			p.foregroundErr = err
			expected = CopyRequiredMessage(Unsent(err))
		} else {
			p.sendErr = err
		}
		got := (Policy{p}).Deliver(context.Background(), want, "private transcript", DirectInput)
		if !errors.Is(got, ErrCopyRequired) || CopyRequiredMessage(got) != expected || p.copies != 0 {
			t.Fatalf("lost bounded rejection: %v", got)
		}
	}
}

func TestAttributeRejectionCategories(t *testing.T) {
	for _, field := range []string{"focused_app", "focused_element", "focused_window", "element_window", "role", "enabled"} {
		for _, kind := range []string{"cannot_complete", "unsupported", "no_value", "invalid_element", "api_disabled", "not_implemented", "failure", "other"} {
			reason := field + "__" + kind
			if err := NewRejection(Capture, reason); err == ErrCopyRequired {
				t.Fatalf("lost diagnostic %s", reason)
			}
		}
	}
	for _, reason := range []string{"private__failure", "role__private", "role__failure__private", "role"} {
		if NewRejection(Capture, reason) != ErrCopyRequired {
			t.Fatal("unbounded category accepted")
		}
	}
}

func TestUnknownRejectionsNeverExposeRawData(t *testing.T) {
	generic := CopyRequiredMessage(ErrCopyRequired)
	for _, err := range []error{nil, errors.New("private target text"), NewRejection(Stage("private"), "value_not_settable"), NewRejection(Capture, "private text"), ErrCopyRequired} {
		if got := CopyRequiredMessage(err); got != generic {
			t.Fatalf("unsafe message=%q", got)
		}
	}
	want := Target{DarwinToken: 1, ProcessID: 42, ProcessCreationTime: 99}
	for _, sending := range []bool{false, true} {
		p := &rejectingPlatform{fake: fake{target: want}}
		if sending {
			p.sendErr = errors.New("private send error")
		} else {
			p.foregroundErr = errors.New("private AX error")
		}
		got := (Policy{p}).Deliver(context.Background(), want, "secret", DirectInput)
		if !errors.Is(got, ErrCopyRequired) || strings.Contains(got.Error()+CopyRequiredMessage(got), "private") {
			t.Fatalf("raw error retained: %v", got)
		}
	}
}
