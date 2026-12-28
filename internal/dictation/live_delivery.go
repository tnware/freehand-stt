package dictation

import (
	"context"
	"strings"
	"sync"
	"time"

	"github.com/tnware/freehand-stt/internal/config"
	"github.com/tnware/freehand-stt/internal/insertion"
	"go.tnw.sh/freehand/compatibility"
	"go.tnw.sh/freehand/modelprofile"
	"go.tnw.sh/freehand/realtime"
)

// liveDelivery types streamed words into the captured destination. It only ever
// appends: words already typed are never replaced, so a revision ends live typing.
// It has one worker and one coalescing mailbox, not a goroutine or queue per
// caption. Its context belongs exclusively to one recording run.
type liveDelivery struct {
	mu                  sync.Mutex
	reportMu            sync.Mutex
	ctx                 context.Context
	cancel              context.CancelFunc
	policy              insertion.Policy
	target              insertion.Target
	wake, finish, done  chan struct{}
	once                sync.Once
	want                string // everything the destination should contain so far
	partial             string // streamed words not yet covered by a final
	segment             uint64
	final, posted       string
	attempted, disabled bool
	away                bool // paused because another window is focused
	held                bool // words are waiting for held keys, such as a held shortcut
	err                 error
	notify              func(string)
}

const (
	liveTypingMessage  = "Recording; typing as you speak"
	livePausedMessage  = "Recording; typing paused until you return to the original window"
	liveNoFieldMessage = "Recording; there is no text field to type into, so the text will be ready to copy"
	liveHeldMessage    = "Recording; words are typed when you let go of the keys"
	modifierPoll       = 20 * time.Millisecond
	focusPoll          = 100 * time.Millisecond
)

type liveDeliveryResult struct {
	final, posted string
	attempted     bool
	err           error
}

func liveInsertEnabled(cfg config.Settings) bool {
	return cfg.LiveInsert && cfg.AutoInsert && !cfg.PostProcessing.Enabled && cfg.VoiceTranscription.Realtime && streamsTypeableWords(cfg.VoiceTranscription)
}

// streamsTypeableWords lists the pairs whose streamed words may be typed. NeMo
// identifies its completed turns, and llama.cpp only ever adds text. vLLM
// previews can change until the recording ends.
func streamsTypeableWords(v config.VoiceTranscriptionSettings) bool {
	switch v.CompatibilityProfile {
	case compatibility.NeMoSpeechV1:
		return v.ModelProfile == modelprofile.Nemotron35
	case compatibility.LlamaCPP:
		return v.ModelProfile == modelprofile.VoxtralRealtime
	default:
		return false
	}
}
func newLiveDelivery(ctx context.Context, policy insertion.Policy, target insertion.Target, notify func(string)) *liveDelivery {
	ctx, cancel := context.WithCancel(ctx)
	d := &liveDelivery{ctx: ctx, cancel: cancel, policy: policy, target: target, notify: notify, wake: make(chan struct{}, 1), finish: make(chan struct{}), done: make(chan struct{})}
	go d.run()
	return d
}
func (d *liveDelivery) offer(update realtime.Update) {
	if d == nil {
		return
	}
	d.mu.Lock()
	safe := true
	if update.Finalized {
		safe = update.EventID != "" && strings.HasPrefix(update.Final, d.final)
		if strings.HasPrefix(update.Final, d.final) {
			d.final = update.Final
		}
		d.partial = ""
		d.want = update.Final
	} else if update.Partial == "" && update.Final != "" && strings.HasPrefix(update.Final, d.want) {
		// llama.cpp ends a recording with the complete text and no event identity.
		d.final, d.partial, d.want = update.Final, "", update.Final
	} else {
		safe = !restarted(d.partial, update.Partial)
		d.partial = update.Partial
		d.want = streamedText(update.Final, update.Partial)
	}
	if !safe {
		d.disabled = true
		if d.attempted {
			d.err = insertion.ErrCopyRequired
			d.cancel()
		}
	}
	d.mu.Unlock()
	d.report()
	d.signal()
}

// streamedText joins words the same way the session joins its final turns, so a
// final normally extends what was already typed.
func streamedText(final, partial string) string {
	// Hold back a possible language tag; the session strips it from the final.
	partial, _, _ = strings.Cut(partial, "<")
	return strings.TrimSpace(final + " " + strings.TrimSpace(partial))
}

// restarted reports that a server revised words it had already streamed. NeMo
// then resends the whole turn in place of the next words, which would otherwise
// be typed as a repeat.
func restarted(previous, current string) bool {
	next, extends := strings.CutPrefix(current, previous)
	if !extends {
		return true
	}
	previous, next = strings.TrimSpace(previous), strings.TrimSpace(next)
	same := 0
	for same < min(len(previous), len(next)) && previous[same] == next[same] {
		same++
	}
	return len(previous) >= 8 && same*2 >= len(previous)
}
func (d *liveDelivery) abort() {
	if d == nil {
		return
	}
	d.mu.Lock()
	d.disabled = true
	d.err = insertion.ErrCopyRequired
	d.cancel()
	d.mu.Unlock()
	d.report()
}
func (d *liveDelivery) report() {
	d.reportMu.Lock()
	defer d.reportMu.Unlock()
	if d.notify == nil {
		return
	}
	d.mu.Lock()
	message := liveTypingMessage
	if d.away {
		message = livePausedMessage
	} else if d.held {
		message = liveHeldMessage
	}
	if d.disabled {
		message = "Recording; text will be typed after stopping"
		if d.attempted {
			message = "Live typing stopped; recording continues. You can copy the full text afterwards."
		}
	}
	if !d.target.Valid() {
		message = liveNoFieldMessage
	}
	d.mu.Unlock()
	d.notify(message)
}
func (d *liveDelivery) wait() liveDeliveryResult {
	if d == nil {
		return liveDeliveryResult{}
	}
	d.once.Do(func() { close(d.finish) })
	<-d.done
	d.mu.Lock()
	defer d.mu.Unlock()
	final := d.final
	// Words already typed stay recoverable when no final covers them.
	if strings.HasPrefix(d.posted, final) {
		final = d.posted
	}
	return liveDeliveryResult{final: final, posted: d.posted, attempted: d.attempted, err: d.err}
}
func (d *liveDelivery) run() {
	defer close(d.done)
	defer d.cancel()
	var session *insertion.Session
	defer func() {
		if session != nil {
			session.Close()
		}
	}()
	deliver := func(finishing bool) {
		defer d.report()
		focused := d.focused()
		d.mu.Lock()
		want := d.want
		after := ""
		if finishing {
			after = separator(want)
		}
		// Only the space after the last word is left. Losing it is harmless.
		onlySpace := want == d.posted
		if d.disabled || d.err != nil || d.ctx.Err() != nil || onlySpace && (after == "" || !focused) {
			d.mu.Unlock()
			return
		}
		if !strings.HasPrefix(want, d.posted) {
			d.err = insertion.ErrCopyRequired
			d.disabled = true
			d.mu.Unlock()
			return
		}
		if !focused {
			// Nothing was sent, so typing can resume later. Once recording has
			// ended, text that is already partly typed needs an explicit Copy. Text
			// never typed takes the normal one-shot delivery path instead.
			if finishing && d.attempted {
				d.err = insertion.ErrCopyRequired
				d.disabled = true
			}
			d.mu.Unlock()
			if !finishing {
				d.signal()
			}
			return
		}
		suffix := want[len(d.posted):] + after
		// Adopt and reserve the attempt atomically with mailbox eligibility.
		// BeginSession performs no native validation for a valid target.
		if session == nil {
			var err error
			session, err = d.policy.BeginSession(d.ctx, d.target, insertion.DirectInput)
			if err != nil {
				d.disabled = true
				d.mu.Unlock()
				return
			}
		}
		d.segment++
		segment := d.segment
		d.attempted = true // Consume before native work, including an ambiguous failure.
		d.mu.Unlock()
		sendCtx, cancel := context.WithTimeout(d.ctx, 3*time.Second)
		err := session.Deliver(sendCtx, segment, suffix)
		cancel()
		d.mu.Lock()
		if err != nil && !onlySpace {
			d.err = insertion.CopyRequired(err)
			d.disabled = true
		} else {
			d.posted = want
		}
		d.mu.Unlock()
	}
	for {
		select {
		case <-d.ctx.Done():
			return
		case <-d.finish:
			deliver(true)
			return
		case <-d.wake:
			d.waitUntilTypeable()
			deliver(false)
		}
	}
}

// waitUntilTypeable keeps words queued while the user is in another window, or
// holds Shift, Ctrl, Alt or the Windows/Command key, including a held recording
// shortcut. Everything queued is typed together afterwards, and only ever into
// the target captured at recording start. The native send still checks again.
func (d *liveDelivery) waitUntilTypeable() {
	for {
		focused := d.focused()
		held := focused && !d.policy.ModifiersReleased()
		d.setWaiting(!focused, held)
		if focused && !held {
			return
		}
		poll := modifierPoll
		if !focused {
			poll = focusPoll
		}
		timer := time.NewTimer(poll)
		select {
		case <-d.ctx.Done():
			timer.Stop()
			return
		case <-d.finish:
			timer.Stop()
			return
		case <-timer.C:
		}
	}
}

// An invalid capture can never regain focus; BeginSession rejects it instead.
func (d *liveDelivery) focused() bool {
	return !d.target.Valid() || d.policy.TargetFocused(d.target)
}

func (d *liveDelivery) setWaiting(away, held bool) {
	d.mu.Lock()
	changed := d.away != away || d.held != held
	d.away, d.held = away, held
	d.mu.Unlock()
	if changed {
		d.report()
	}
}

func (d *liveDelivery) signal() {
	select {
	case d.wake <- struct{}{}:
	default:
	}
}

func liveRecoveryMessage(message string) string {
	if !strings.HasSuffix(message, ".") {
		message += "."
	}
	return message + " Text already typed has not been removed. Copy the transcript if you need the rest."
}
