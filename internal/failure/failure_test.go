package failure

import (
	"errors"
	"fmt"
	"testing"

	"go.tnw.sh/freehand/inference"
	"go.tnw.sh/freehand/realtime"
)

func TestOfKeepsOnlyBoundedFields(t *testing.T) {
	refused := fmt.Errorf("wrapped: %w", &inference.Error{Kind: inference.KindHTTP, Status: 401, Message: "refused"})
	for _, test := range []struct {
		source Source
		err    error
		want   Failure
	}{
		{Request, nil, Failure{}},
		{Request, errors.New("choose a model first"), Failure{}},
		{Request, refused, Failure{Source: Request, Kind: inference.KindHTTP, HTTPStatus: 401}},
		{Live, &realtime.Error{Kind: realtime.KindTimeout}, Failure{Source: Live, Kind: realtime.KindTimeout}},
		// The library also reports live problems it did not classify.
		{Live, errors.New("connection failed"), Failure{Source: Live}},
		// A microphone problem is never the server's, whatever wrapped it.
		{Microphone, refused, Failure{Source: Microphone}},
	} {
		if got := Of(test.source, test.err); got != test.want {
			t.Errorf("Of(%s, %v) = %+v, want %+v", test.source, test.err, got, test.want)
		}
	}
}
