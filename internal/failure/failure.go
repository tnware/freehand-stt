// Package failure says why an operation failed in bounded fields, so the
// interface can explain it without reading anything back out of error text.
package failure

import (
	"errors"

	"go.tnw.sh/freehand/inference"
	"go.tnw.sh/freehand/realtime"
)

// Source is the part of the app that failed.
type Source string

const (
	Request    Source = "request"
	Live       Source = "live"
	Microphone Source = "microphone"
	// Vocabulary means the saved word list cannot be used with the model.
	Vocabulary Source = "vocabulary"
)

// Failure is empty when the operation's own message already says enough.
type Failure struct {
	Source Source `json:"source,omitempty"`
	// Kind is the client library's classification.
	Kind string `json:"kind,omitempty"`
	// HTTPStatus is set when a server answered with an error.
	HTTPStatus int `json:"httpStatus,omitempty"`
}

// Of classifies err. A request that failed for a reason the client library did
// not classify, such as a rejected setting, has a message written for people.
func Of(source Source, err error) Failure {
	if err == nil {
		return Failure{}
	}
	if source == Microphone {
		return Failure{Source: source}
	}
	if request, ok := errors.AsType[*inference.Error](err); ok {
		return Failure{Source: source, Kind: request.Kind, HTTPStatus: request.Status}
	}
	if live, ok := errors.AsType[*realtime.Error](err); ok {
		return Failure{Source: source, Kind: live.Kind, HTTPStatus: live.Status}
	}
	if source == Live {
		return Failure{Source: source}
	}
	return Failure{}
}
