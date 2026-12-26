package audio

import (
	"errors"

	"go.tnw.sh/freehand/pcm"
)

const (
	VADFrameMilliseconds = pcm.FrameMilliseconds
	VADFrameSamples      = pcm.FrameSamples
	VADFrameBytes        = pcm.FrameBytes
)

var ErrStreamOverrun = errors.New("microphone processing could not keep up")

// PCMStreamSink is written by a stopped-before-close native capture owner.
type PCMStreamSink interface {
	WritePCM([]byte) bool
	Close()
}

// FramePipe shares bounded PCM transport without moving capture policy.
type FramePipe = pcm.FramePipe

func NewFramePipe() *FramePipe { return pcm.NewFramePipe() }
