//go:build !windows

package app

// yieldForeground is needed only on Windows; macOS activates the running app.
func yieldForeground(string) {}
