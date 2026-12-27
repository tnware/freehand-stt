// Package testwait holds the time limit tests use while waiting for something
// that must happen. A passing test never waits this long; the limit only stops
// a broken one from hanging, so it is far above what a slow CI machine needs.
package testwait

import (
	"testing"
	"time"
)

const Limit = 30 * time.Second

// Until polls until done reports true and fails the test at Limit.
func Until(t testing.TB, what string, done func() bool) {
	t.Helper()
	deadline := time.Now().Add(Limit)
	for !done() {
		if time.Now().After(deadline) {
			t.Fatalf("timed out waiting for %s", what)
		}
		time.Sleep(time.Millisecond)
	}
}
