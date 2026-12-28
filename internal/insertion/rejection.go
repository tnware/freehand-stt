package insertion

import (
	"errors"
	"strings"
)

// Stage identifies the operation that rejected automatic insertion, not an app.
type Stage string

const (
	Capture  Stage = "capture"
	Validate Stage = "validate"
	Send     Stage = "send"
)

// rejection retains only allowlisted constants, never a wrapped platform error,
// AX metadata, target identity or transcript. Its sentinel remains compatible
// with existing copy-required callers on every platform.
type rejection struct {
	stage  Stage
	reason string
	// unsent is set only when the refusal came before any text was dispatched.
	unsent bool
}

func (e *rejection) Error() string {
	return "automatic insertion unavailable (" + string(e.stage) + ": " + e.reason + ")"
}
func (e *rejection) Unwrap() error { return ErrCopyRequired }

// Unsent records that a refusal came before any text was dispatched, so the
// explanation can say that nothing was typed.
func Unsent(err error) error {
	rejected := &rejection{stage: Validate, reason: "target_unavailable"}
	var r *rejection
	if errors.As(err, &r) && r != nil {
		rejected.stage, rejected.reason = r.stage, r.reason
	}
	rejected.unsent = true
	return rejected
}

// NewRejection fails closed to generic copy guidance for unknown categories.
func NewRejection(stage Stage, reason string) error {
	switch stage {
	case Capture, Validate, Send:
	default:
		return ErrCopyRequired
	}
	if attributeRejection(reason) {
		return &rejection{stage: stage, reason: reason}
	}
	switch reason {
	case "owner_invalid", "target_invalid", "input_invalid", "ax_not_trusted", "secure_input",
		"pid_invalid", "self_target", "process_start_unavailable", "process_start_zero",
		"attribute_read_failed", "element_type_invalid", "element_timeout_failed",
		"role_not_allowed", "subrole_unavailable_or_secure", "not_enabled",
		"protected_content_unknown_or_true", "value_settable_query_failed", "value_not_settable",
		"system_element_unavailable", "system_timeout_failed", "focused_app_unavailable",
		"app_pid_failed", "focused_element_unavailable", "focused_window_unavailable",
		"element_pid_failed", "window_pid_failed", "element_pid_mismatch", "window_pid_mismatch",
		"element_window_unavailable", "element_window_mismatch", "process_start_changed",
		"secure_input_late", "ax_not_trusted_late", "process_changed", "process_reused",
		"focused_element_changed", "focused_window_changed", "modifiers_held",
		"event_source_unavailable", "keyboard_event_unavailable",
		"target_changed", "target_unavailable":
		return &rejection{stage: stage, reason: reason}
	default:
		return ErrCopyRequired
	}
}

// Attribute diagnostics contain only a known query and a bounded AX error kind.
func attributeRejection(reason string) bool {
	field, kind, ok := strings.Cut(reason, "__")
	if !ok {
		return false
	}
	switch field {
	case "focused_app", "focused_element", "focused_window", "element_window", "role", "enabled":
	default:
		return false
	}
	switch kind {
	case "cannot_complete", "unsupported", "no_value", "invalid_element", "api_disabled", "not_implemented", "failure", "other":
		return true
	}
	return false
}

// CopyRequired preserves a structured rejection while dropping raw wrappers.
// Callers may store this result for a run without retaining sensitive errors.
func CopyRequired(err error) error {
	var r *rejection
	if errors.As(err, &r) && r != nil {
		if bounded := NewRejection(r.stage, r.reason); bounded == ErrCopyRequired || !r.unsent {
			return bounded
		}
		return Unsent(r)
	}
	return ErrCopyRequired
}

// NoFieldMessage explains a recording that began without anywhere to type.
// Nothing was sent, so unlike a failed insertion there is nothing to check for
// in another window. ok is false for a reason that points at a real field.
func NoFieldMessage(captureErr error) (message string, ok bool) {
	const guidance = " Copy the transcript and paste it where you want it."
	r, explained := CopyRequired(captureErr).(*rejection)
	switch {
	case !explained:
		return "Freehand found no text field to type into when you started recording." + guidance, true
	case r.reason == "self_target":
		return "Freehand was the active window, so there was nowhere to type." + guidance, true
	default:
		return "", false
	}
}

// CopyRequiredMessage describes a focus change only for a confirmed mismatch.
// It says nothing was typed only when the refusal came before any dispatch:
// native event posting has no delivery acknowledgement and may be partial.
func CopyRequiredMessage(err error) string {
	const (
		guidance = " Copy the transcript and paste it where you want it."
		check    = " Some of it may already be there, so check before you paste."
	)
	r, ok := CopyRequired(err).(*rejection)
	if !ok {
		return "Freehand could not type your words." + guidance + check
	}
	cause := "Freehand could not type your words (" + string(r.stage) + ": " + r.reason + ")."
	if r.stage != Capture {
		switch r.reason {
		// Only a confirmed identity mismatch means the user moved. Missing or
		// unsupported accessibility metadata must never imply it.
		case "target_changed", "process_changed", "focused_window_changed", "focused_element_changed":
			cause = "You moved to another window or field, so Freehand stopped typing."
			if r.unsent {
				cause = "You moved to another window or field, so nothing was typed."
			}
		case "target_unavailable":
			cause = "The window you were dictating into was no longer ready for text."
			if r.unsent {
				cause = "The window you were dictating into was not ready for text, so nothing was typed."
			}
		case "modifiers_held":
			cause = "A key such as Ctrl or Shift was held down, so Freehand could not type."
		}
	}
	if r.stage != Capture && !r.unsent {
		return cause + guidance + check
	}
	return cause + guidance
}
