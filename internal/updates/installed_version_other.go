//go:build !windows

package updates

// Only Windows keeps a separate installed-apps entry.
func recordInstalledVersion(string) error { return nil }
