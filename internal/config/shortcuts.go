package config

import "github.com/tnware/freehand-stt/internal/hotkey"

// Shortcuts returns every saved shortcut, keyed by what it does.
func (s Settings) Shortcuts() hotkey.ShortcutAssignments {
	return hotkey.ShortcutAssignments{
		ToggleRecording: s.ToggleShortcut,
		ShowFreehand:    s.ShowShortcut,
		HoldToTalk:      s.HoldShortcut,
		CopyLast:        s.CopyShortcut,
	}
}

// WithShortcuts returns the settings with every shortcut replaced.
func (s Settings) WithShortcuts(next hotkey.ShortcutAssignments) Settings {
	s.ToggleShortcut = next.ToggleRecording
	s.ShowShortcut = next.ShowFreehand
	s.HoldShortcut = next.HoldToTalk
	s.CopyShortcut = next.CopyLast
	return s
}
