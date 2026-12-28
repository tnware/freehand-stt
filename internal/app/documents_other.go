//go:build !windows

package app

// documentsFolder is empty where the save dialog remembers its own folder.
func documentsFolder() string { return "" }
