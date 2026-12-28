package dictation

import (
	"context"
	"errors"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"

	"github.com/tnware/freehand-stt/internal/insertion"
	"github.com/tnware/freehand-stt/internal/testwait"
	"go.tnw.sh/freehand/realtime"
)

type segmentFixture struct {
	mu                sync.Mutex
	parts             []string
	ones              []string
	sends             chan string
	failure           error
	block             chan struct{}
	copies            int
	foregroundEntered chan struct{}
	foregroundRelease chan struct{}
	held, away        atomic.Bool
}

func (p *segmentFixture) TargetFocused(insertion.Target) bool { return !p.away.Load() }

func (p *segmentFixture) ModifiersReleased() bool { return !p.held.Load() }

func (*segmentFixture) CaptureTarget() (insertion.Target, error) { return validTarget(), nil }
func (p *segmentFixture) Foreground() (insertion.Target, error) {
	if p.foregroundEntered != nil {
		p.foregroundEntered <- struct{}{}
		<-p.foregroundRelease
	}
	return validTarget(), nil
}
func (p *segmentFixture) InsertUnicode(_ context.Context, _ insertion.Target, text string) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.ones = append(p.ones, text)
	return nil
}
func (p *segmentFixture) Copy(context.Context, string) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.copies++
	return nil
}
func (*segmentFixture) ReleaseTarget(insertion.Target) {}
func (p *segmentFixture) InsertSegment(ctx context.Context, _ insertion.Target, text string) error {
	p.mu.Lock()
	p.parts = append(p.parts, text)
	p.mu.Unlock()
	if p.sends != nil {
		p.sends <- text
	}
	if p.block != nil {
		select {
		case <-p.block:
		case <-ctx.Done():
			return ctx.Err()
		}
	}
	return p.failure
}
func finalUpdate(id uint64, text string) realtime.Update {
	return realtime.Update{Final: text, Finalized: true, EventID: "event", Turn: id}
}
func awaitSend(t *testing.T, p *segmentFixture) string {
	t.Helper()
	select {
	case s := <-p.sends:
		return s
	case <-time.After(testwait.Limit):
		t.Fatal("no segment attempt")
		return ""
	}
}

// awaitMessage waits for a state to be reported, skipping earlier ones.
func awaitMessage(t *testing.T, messages <-chan string, want string) {
	t.Helper()
	for {
		select {
		case got := <-messages:
			if got == want {
				return
			}
		case <-time.After(testwait.Limit):
			t.Fatalf("%q was not reported", want)
		}
	}
}

func TestLiveDeliveryFinalsAreIncrementalAndFinishDoesNotReplay(t *testing.T) {
	p := &segmentFixture{sends: make(chan string, 10)}
	d := newLiveDelivery(t.Context(), insertion.Policy{Platform: p}, validTarget(), nil)
	d.offer(finalUpdate(2, "Hello"))
	if got := awaitSend(t, p); got != "Hello" {
		t.Fatal(got)
	}
	d.offer(finalUpdate(3, "Hello world"))
	if got := awaitSend(t, p); got != " world" {
		t.Fatal(got)
	}
	d.offer(finalUpdate(4, "Hello world"))
	got := d.wait()
	if got.err != nil || got.posted != "Hello world" || !got.attempted {
		t.Fatalf("%+v", got)
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	if strings.Join(p.parts, "") != "Hello world " || p.copies != 0 {
		t.Fatalf("parts=%q copies=%d", p.parts, p.copies)
	}
}

func TestLiveDeliveryKeepsTypedWordsWhenOnlyTheSpaceIsLost(t *testing.T) {
	for _, away := range []bool{true, false} {
		p := &spaceFailure{segmentFixture: segmentFixture{sends: make(chan string, 10)}}
		d := newLiveDelivery(t.Context(), insertion.Policy{Platform: p}, validTarget(), nil)
		d.offer(finalUpdate(2, "all typed"))
		awaitSend(t, &p.segmentFixture)
		p.away.Store(away)
		if got := d.wait(); got.err != nil || got.posted != "all typed" || got.final != got.posted {
			t.Fatalf("away=%v %+v", away, got)
		}
	}
}

// spaceFailure rejects only the space typed after the last word.
type spaceFailure struct{ segmentFixture }

func (p *spaceFailure) InsertSegment(ctx context.Context, target insertion.Target, text string) error {
	if text == " " {
		return errors.New("rejected")
	}
	return p.segmentFixture.InsertSegment(ctx, target, text)
}

func TestSeparatorKeepsDictationsApart(t *testing.T) {
	for text, want := range map[string]string{
		"":              "",
		"The plan.":     " ",
		"Really?":       " ",
		"...":           " ",
		"Line\n":        "",
		"Done ":         "",
		"안녕하세요.":        " ",
		"你好。":           "",
		"これはテストです":      "",
		"สวัสดี":        "",
		"Meet at 3 pm!": " ",
	} {
		if got := separator(text); got != want {
			t.Errorf("separator(%q) = %q, want %q", text, got, want)
		}
	}
}
func TestLiveDeliveryFailureAndMissingIdentityNeverResume(t *testing.T) {
	for _, mode := range []string{"send", "missing", "prefix"} {
		t.Run(mode, func(t *testing.T) {
			p := &segmentFixture{sends: make(chan string, 10), block: make(chan struct{})}
			if mode == "send" {
				p.failure = insertion.ErrCopyRequired
			}
			d := newLiveDelivery(t.Context(), insertion.Policy{Platform: p}, validTarget(), nil)
			d.offer(finalUpdate(2, "first"))
			awaitSend(t, p)
			if mode == "missing" {
				u := finalUpdate(3, "first second")
				u.EventID = ""
				d.offer(u)
			}
			if mode == "prefix" {
				d.offer(finalUpdate(3, "changed"))
			}
			d.offer(finalUpdate(4, "first second third"))
			close(p.block)
			got := d.wait()
			if got.err == nil || !got.attempted {
				t.Fatalf("%+v", got)
			}
			p.mu.Lock()
			defer p.mu.Unlock()
			if len(p.parts) != 1 || p.copies != 0 {
				t.Fatalf("replayed: %v", p.parts)
			}
		})
	}
}
func TestLiveDeliveryUnknownBeforeAttemptFallsBackPermanently(t *testing.T) {
	p := &segmentFixture{}
	d := newLiveDelivery(t.Context(), insertion.Policy{Platform: p}, validTarget(), nil)
	u := finalUpdate(2, "first")
	u.EventID = ""
	d.offer(u)
	d.offer(finalUpdate(3, "first second"))
	got := d.wait()
	if got.attempted || got.final != "first second" {
		t.Fatalf("%+v", got)
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	if len(p.parts) != 0 {
		t.Fatal(p.parts)
	}
}
func TestLiveDeliveryCancellationStopsBlockedSend(t *testing.T) {
	p := &segmentFixture{sends: make(chan string, 10), block: make(chan struct{})}
	ctx, cancel := context.WithCancel(t.Context())
	d := newLiveDelivery(ctx, insertion.Policy{Platform: p}, validTarget(), nil)
	d.offer(finalUpdate(2, "keep me"))
	awaitSend(t, p)
	cancel()
	got := d.wait()
	if !got.attempted || got.final != "keep me" || got.err == nil {
		t.Fatalf("%+v", got)
	}
	if !strings.Contains(liveRecoveryMessage("Cancelled."), "has not been removed") {
		t.Fatal("missing no-undo warning")
	}
}

func TestLiveDeliveryTimeoutPoisonsAndBoundsFinish(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		p := &segmentFixture{sends: make(chan string, 10), block: make(chan struct{})}
		d := newLiveDelivery(t.Context(), insertion.Policy{Platform: p}, validTarget(), nil)
		d.offer(finalUpdate(2, "bounded"))
		awaitSend(t, p)
		started := time.Now()
		got := d.wait()
		if got.err == nil || !got.attempted || time.Since(started) > 4*time.Second {
			t.Fatalf("unbounded or unsafe result: %+v", got)
		}
	})
}

func TestLiveDeliveryCoalescesBlockedSuccess(t *testing.T) {
	p := &segmentFixture{sends: make(chan string, 10), block: make(chan struct{})}
	d := newLiveDelivery(t.Context(), insertion.Policy{Platform: p}, validTarget(), nil)
	d.offer(finalUpdate(2, "first"))
	awaitSend(t, p)
	d.offer(finalUpdate(3, "first second"))
	d.offer(finalUpdate(4, "first second third"))
	close(p.block)
	got := d.wait()
	if got.err != nil || got.posted != "first second third" {
		t.Fatalf("%+v", got)
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	// The closing space joins the last segment or follows it, depending on timing.
	if p.parts[0] != "first" || !strings.HasPrefix(p.parts[1], " second third") || strings.Join(p.parts, "") != "first second third " {
		t.Fatalf("not coalesced: %v", p.parts)
	}
}

func words(final, partial string) realtime.Update {
	return realtime.Update{Turn: 1, Final: final, Partial: partial}
}

func TestLiveDeliveryTypesWordsAsTheyStream(t *testing.T) {
	p := &segmentFixture{sends: make(chan string, 10)}
	d := newLiveDelivery(t.Context(), insertion.Policy{Platform: p}, validTarget(), nil)
	for _, step := range []struct {
		update realtime.Update
		typed  string
	}{
		{words("", "The"), "The"},
		{words("", "The budge"), " budge"},
		{words("", "The budget"), "t"},
		{finalUpdate(2, "The budget."), "."},
		{words("The budget.", " Next"), " Next"},
		{words("The budget.", " Next year<en-"), " year"},
		{finalUpdate(3, "The budget. Next year?"), "?"},
	} {
		d.offer(step.update)
		if got := awaitSend(t, p); got != step.typed {
			t.Fatalf("typed %q, want %q", got, step.typed)
		}
	}
	got := d.wait()
	if got.err != nil || got.posted != "The budget. Next year?" || got.final != got.posted {
		t.Fatalf("%+v", got)
	}
}

func TestLiveDeliveryStopsWhenTypedWordsAreRevised(t *testing.T) {
	for name, revision := range map[string]realtime.Update{
		"final": finalUpdate(2, "Do on March third."),
		// A revising server resends the whole turn after the words it replaces.
		"restream": words("", "due on March thirddue on March 3rd"),
		"shorter":  words("", "due on"),
	} {
		t.Run(name, func(t *testing.T) {
			p := &segmentFixture{sends: make(chan string, 10)}
			d := newLiveDelivery(t.Context(), insertion.Policy{Platform: p}, validTarget(), nil)
			d.offer(words("", "due on March third"))
			awaitSend(t, p)
			d.offer(revision)
			got := d.wait()
			if got.err == nil || !got.attempted {
				t.Fatalf("%+v", got)
			}
			p.mu.Lock()
			defer p.mu.Unlock()
			if len(p.parts) != 1 || p.copies != 0 {
				t.Fatalf("typed over a revision: %v", p.parts)
			}
		})
	}
}

func TestLiveDeliveryAllowsRepeatedWords(t *testing.T) {
	text := ""
	for range 12 {
		next := text + " no"
		if restarted(text, next) {
			t.Fatalf("repeated speech treated as a revision after %q", text)
		}
		text = next
	}
}

func TestLiveDeliveryWaitsForHeldModifiersThenCatchesUp(t *testing.T) {
	p := &segmentFixture{sends: make(chan string, 10)}
	p.held.Store(true)
	messages := make(chan string, 50)
	d := newLiveDelivery(t.Context(), insertion.Policy{Platform: p}, validTarget(), func(m string) { messages <- m })
	d.offer(words("", "one"))
	d.offer(words("", "one two"))
	awaitMessage(t, messages, liveHeldMessage)
	select {
	case got := <-p.sends:
		t.Fatalf("typed %q with a modifier held", got)
	case <-time.After(5 * modifierPoll):
	}
	d.offer(words("", "one two three"))
	p.held.Store(false)
	if got := awaitSend(t, p); got != "one two three" {
		t.Fatal(got)
	}
	awaitMessage(t, messages, liveTypingMessage)
	if got := d.wait(); got.err != nil || got.posted != "one two three" {
		t.Fatalf("%+v", got)
	}
}

func TestLiveDeliveryFinishesWhileModifiersAreHeld(t *testing.T) {
	p := &segmentFixture{sends: make(chan string, 10)}
	p.held.Store(true)
	d := newLiveDelivery(t.Context(), insertion.Policy{Platform: p}, validTarget(), nil)
	d.offer(finalUpdate(2, "held to talk"))
	got := d.wait()
	if got.err != nil || got.posted != "held to talk" {
		t.Fatalf("%+v", got)
	}
}

func TestLiveDeliveryPausesAwayAndResumesInTheSameTarget(t *testing.T) {
	p := &segmentFixture{sends: make(chan string, 10)}
	messages := make(chan string, 50)
	d := newLiveDelivery(t.Context(), insertion.Policy{Platform: p}, validTarget(), func(m string) { messages <- m })
	d.offer(words("", "one"))
	awaitSend(t, p)
	p.away.Store(true)
	d.offer(words("", "one two"))
	d.offer(words("", "one two three"))
	awaitMessage(t, messages, livePausedMessage)
	select {
	case got := <-p.sends:
		t.Fatalf("typed %q while away", got)
	case <-time.After(2 * focusPoll):
	}
	p.away.Store(false)
	if got := awaitSend(t, p); got != " two three" {
		t.Fatal(got)
	}
	if got := d.wait(); got.err != nil || got.posted != "one two three" {
		t.Fatalf("%+v", got)
	}
}

func TestLiveDeliveryFinishedAwayNeedsCopy(t *testing.T) {
	for _, typedFirst := range []bool{true, false} {
		p := &segmentFixture{sends: make(chan string, 10)}
		d := newLiveDelivery(t.Context(), insertion.Policy{Platform: p}, validTarget(), nil)
		if typedFirst {
			d.offer(words("", "one"))
			awaitSend(t, p)
		}
		p.away.Store(true)
		d.offer(finalUpdate(2, "one two."))
		got := d.wait()
		// Text that was never typed is left to the normal delivery path.
		if got.attempted != typedFirst || (got.err != nil) != typedFirst || got.final != "one two." {
			t.Fatalf("typedFirst=%v %+v", typedFirst, got)
		}
		p.mu.Lock()
		if joined := strings.Join(p.parts, ""); (typedFirst && joined != "one") || (!typedFirst && joined != "") {
			t.Fatalf("typed %q while away", joined)
		}
		p.mu.Unlock()
	}
}

func TestLiveDeliveryFinishesFromUnidentifiedCompleteText(t *testing.T) {
	for _, tc := range []struct {
		name, last string
		revised    bool
	}{
		{"extends", "one two three.", false},
		{"same", "one two", false},
		{"revises", "won too", true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			p := &segmentFixture{sends: make(chan string, 10)}
			d := newLiveDelivery(t.Context(), insertion.Policy{Platform: p}, validTarget(), nil)
			d.offer(words("", "one two"))
			awaitSend(t, p)
			d.offer(realtime.Update{Turn: 2, Final: tc.last})
			got := d.wait()
			if tc.revised {
				if got.err == nil || got.posted != "one two" {
					t.Fatalf("typed over a revision: %+v", got)
				}
				return
			}
			if got.err != nil || got.posted != tc.last || got.final != tc.last {
				t.Fatalf("%+v", got)
			}
		})
	}
}
