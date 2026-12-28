package dictation

import (
	"context"
	"errors"
	"unicode"
	"unicode/utf8"
)

// unspaced scripts are written without spaces between sentences.
var unspaced = []*unicode.RangeTable{unicode.Han, unicode.Hiragana, unicode.Katakana, unicode.Thai, unicode.Lao, unicode.Khmer, unicode.Myanmar}

// separator returns what to type after text so the next dictation does not run
// into it. It follows the text because the next target may be an empty field,
// and it never becomes part of the transcript, history or a copy.
func separator(text string) string {
	if last, _ := utf8.DecodeLastRuneInString(text); text == "" || unicode.IsSpace(last) {
		return ""
	}
	for text != "" {
		r, size := utf8.DecodeLastRuneInString(text)
		if unicode.In(r, unspaced...) {
			return ""
		}
		if unicode.IsLetter(r) || unicode.IsNumber(r) {
			break
		}
		text = text[:len(text)-size]
	}
	return " "
}

func (c *recorder) copyPending() error {
	c.mu.Lock()
	if c.closed.Load() {
		c.mu.Unlock()
		return errors.New("application is shutting down")
	}
	text := c.pending
	gen := c.status.Generation
	if text == "" || !c.status.CanCopy {
		c.mu.Unlock()
		return errors.New("no transcript is waiting to be copied")
	}
	if e := c.targetPlatform.Copy(context.Background(), text); e != nil {
		c.mu.Unlock()
		return e
	}
	if c.status.Generation == gen && c.pending == text {
		c.pending = ""
		c.status = Status{State: Idle, Generation: gen, Message: "Transcript copied", Transcript: text}
		s := c.status
		c.mu.Unlock()
		c.publish(s)
		return nil
	}
	c.mu.Unlock()
	return errors.New("pending transcript changed before copy completed")
}

// copyLast puts the last finished dictation on the clipboard, for a shortcut
// used from any app. It never types and never touches a recording in progress.
func (c *recorder) copyLast() error {
	c.mu.Lock()
	pending := c.pending != "" && c.status.CanCopy
	c.mu.Unlock()
	if pending {
		if err := c.copyPending(); err != nil {
			return err
		}
	}
	c.mu.Lock()
	if c.closed.Load() {
		c.mu.Unlock()
		return errors.New("application is shutting down")
	}
	resting := c.status.State == Idle || c.status.State == Failed
	text := c.status.Transcript
	if !resting {
		text = c.kept.status.Transcript
	}
	outcome := CopiedLast
	if text == "" {
		outcome = NothingToCopy
	} else if !pending {
		if err := c.targetPlatform.Copy(context.Background(), text); err != nil {
			c.mu.Unlock()
			return err
		}
	}
	if !resting {
		c.mu.Unlock()
		return nil
	}
	c.status.Outcome = outcome
	status := c.status
	c.mu.Unlock()
	c.publish(status)
	return nil
}

// Explicit current-result commands never depend on optional history retention.
func (c *recorder) copyCurrent(generation uint64) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.closed.Load() || generation != c.status.Generation || c.status.Transcript == "" {
		return errors.New("current transcript is no longer available")
	}
	return c.targetPlatform.Copy(context.Background(), c.status.Transcript)
}

func (c *recorder) clearCurrent(generation uint64) error {
	c.mu.Lock()
	if c.closed.Load() || generation != c.status.Generation || (c.status.State != Idle && c.status.State != Failed) {
		c.mu.Unlock()
		return errors.New("current transcript cannot be cleared")
	}
	c.pending = ""
	c.status = Status{State: Idle, Generation: generation}
	status := c.status
	c.mu.Unlock()
	c.publish(status)
	return nil
}
