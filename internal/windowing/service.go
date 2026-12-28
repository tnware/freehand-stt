// Package windowing owns the renderer boundary for native application windows.
// The application composition root retains the actual Wails window handles;
// this service exposes only the narrow actions the renderer is allowed to ask
// for.
package windowing

import (
	"errors"
	"strings"
	"sync"
)

var settingsSections = map[string]struct{}{
	"local-runtime":       {},
	"vocabulary":          {},
	"general":             {},
	"shortcuts":           {},
	"audio":               {},
	"overlay":             {},
	"server":              {},
	"voice-transcription": {},
	"connections":         {},
	"processing":          {},
	"speech":              {},
	"delivery":            {},
}

type Service struct {
	navigationMu    sync.Mutex
	requestMu       sync.Mutex
	trayPopover     TrayPopoverNavigation
	settingsRequest string
	mainVisible     func() bool
	openSettings    func(string)
	shellReady      func()
	openAbout       func()
	hideAbout       func()
	aboutVisible    func() bool
	processOutput   ProcessOutputNavigation
	outputRequest   ProcessOutputRequest
}

func NewService(
	openSettings func(string),
	shellReady func(),
	openAbout func(),
	hideAbout func(),
	aboutVisible func() bool,
) *Service {
	return &Service{
		openSettings: openSettings,
		shellReady:   shellReady,
		openAbout:    openAbout,
		hideAbout:    hideAbout,
		aboutVisible: aboutVisible,
	}
}

// ShellReady acknowledges that the main renderer has installed its navigation
// listeners. Pending native menu requests may now be delivered exactly once.
func (s *Service) ShellReady() {
	if s.shellReady != nil {
		s.shellReady()
	}
}

// OpenSettings shows the main window at one settings page. The tray uses it, so
// the page is validated here and handed to the main renderer once.
func (s *Service) OpenSettings(section string) error {
	section = strings.TrimSpace(section)
	if section == "" {
		section = "general"
	}
	if _, ok := settingsSections[section]; !ok {
		return errors.New("unknown settings section")
	}
	if s.openSettings == nil {
		return errors.New("settings navigation is unavailable")
	}
	s.navigationMu.Lock()
	defer s.navigationMu.Unlock()
	s.requestMu.Lock()
	s.settingsRequest = section
	s.requestMu.Unlock()
	s.openSettings(section)
	return nil
}

// TakeSettingsRequest returns the page a native entry point asked for, once.
// It is empty when nothing is waiting.
func (s *Service) TakeSettingsRequest() string {
	s.requestMu.Lock()
	defer s.requestMu.Unlock()
	section := s.settingsRequest
	s.settingsRequest = ""
	return section
}

// ConfigureMainWindow tells the renderer whether its own window is on screen.
func ConfigureMainWindow(s *Service, visible func() bool) { s.mainVisible = visible }

// MainVisible reports whether the main window is open, so a page can stop
// polling while nobody can see it.
func (s *Service) MainVisible() bool { return s.mainVisible != nil && s.mainVisible() }

// AboutVisible reports whether the reusable native About window is open,
// including while minimised.
func (s *Service) AboutVisible() bool {
	return s.aboutVisible != nil && s.aboutVisible()
}

// OpenAbout reveals the singleton native About window.
func (s *Service) OpenAbout() error {
	if s.openAbout == nil {
		return errors.New("about window is unavailable")
	}
	s.openAbout()
	return nil
}

// HideAbout hides the singleton About window without destroying its WebView.
func (s *Service) HideAbout() {
	if s.hideAbout != nil {
		s.hideAbout()
	}
}
