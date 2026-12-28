package app

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"

	"github.com/tnware/freehand-stt/internal/config"
	"github.com/tnware/freehand-stt/internal/diagnostics"
	"github.com/tnware/freehand-stt/internal/windowstate"
	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
)

const (
	mainWindowName       = "main"
	mainWindowURL        = "/index.html#main"
	mainWindowWidth      = 1080
	mainWindowHeight     = 720
	mainWindowMinWidth   = 560
	mainWindowMinHeight  = 560
	aboutWindowName      = "about"
	aboutWindowURL       = "/index.html#about"
	aboutWindowWidth     = 620
	aboutWindowHeight    = 440
	aboutWindowMinWidth  = 480
	aboutWindowMinHeight = 360
)

func opaqueWindowTheme() application.ThemeSettings {
	return application.ThemeSettings{
		LightModeActive: &application.WindowTheme{
			TitleBarColour:  application.NewRGBPtr(244, 244, 244),
			TitleTextColour: application.NewRGBPtr(32, 32, 32),
			BorderColour:    application.NewRGBPtr(221, 221, 221),
		},
		LightModeInactive: &application.WindowTheme{
			TitleBarColour:  application.NewRGBPtr(244, 244, 244),
			TitleTextColour: application.NewRGBPtr(107, 107, 107),
			BorderColour:    application.NewRGBPtr(221, 221, 221),
		},
		DarkModeActive: &application.WindowTheme{
			TitleBarColour:  application.NewRGBPtr(18, 18, 18),
			TitleTextColour: application.NewRGBPtr(242, 242, 242),
			BorderColour:    application.NewRGBPtr(56, 56, 56),
		},
		DarkModeInactive: &application.WindowTheme{
			TitleBarColour:  application.NewRGBPtr(18, 18, 18),
			TitleTextColour: application.NewRGBPtr(160, 160, 160),
			BorderColour:    application.NewRGBPtr(56, 56, 56),
		},
	}
}

func windowStartsHidden(startupLaunch, showWindowOnLaunch bool) bool {
	return startupLaunch || !showWindowOnLaunch
}

func nativeAppearance(mode config.AppearanceMode) application.Theme {
	switch mode {
	case config.AppearanceModeLight:
		return application.Light
	case config.AppearanceModeDark:
		return application.Dark
	default:
		return application.SystemDefault
	}
}

func appearanceIsDark(mode config.AppearanceMode, systemDark bool) bool {
	switch mode {
	case config.AppearanceModeLight:
		return false
	case config.AppearanceModeDark:
		return true
	default:
		return systemDark
	}
}

func baseWindowOptions(name, title, url string, width, height, minWidth, minHeight int, hidden, useMica bool, appearanceMode config.AppearanceMode, systemDark bool) application.WebviewWindowOptions {
	return baseWindowOptionsForPlatform(runtime.GOOS, name, title, url, width, height, minWidth, minHeight, hidden, useMica, appearanceMode, systemDark)
}

func baseWindowOptionsForPlatform(osName, name, title, url string, width, height, minWidth, minHeight int, hidden, useMica bool, appearanceMode config.AppearanceMode, systemDark bool) application.WebviewWindowOptions {
	useMica = useMica && osName == "windows"
	effectiveAppearance := config.EffectiveAppearanceMode(useMica, appearanceMode)
	options := application.WebviewWindowOptions{
		Name:      name,
		Title:     title,
		Width:     width,
		Height:    height,
		MinWidth:  minWidth,
		MinHeight: minHeight,
		Hidden:    hidden,
		URL:       url,
		Permissions: map[application.PermissionType]application.Permission{
			application.PermissionMicrophone:    application.PermissionDeny,
			application.PermissionCamera:        application.PermissionDeny,
			application.PermissionGeolocation:   application.PermissionDeny,
			application.PermissionNotifications: application.PermissionDeny,
			application.PermissionClipboardRead: application.PermissionDeny,
		},
		BackgroundColour: application.NewRGB(244, 244, 244),
		BackgroundType:   application.BackgroundTypeSolid,
		Frameless:        false,
		Mac:              application.MacWindow{Appearance: macAppearance(effectiveAppearance), TabbingMode: application.MacWindowTabbingModeDisallowed},
		Windows: application.WindowsWindow{
			BackdropType:                      application.None,
			DisableIcon:                       true,
			Theme:                             nativeAppearance(effectiveAppearance),
			CustomTheme:                       opaqueWindowTheme(),
			DisableFramelessWindowDecorations: false,
		},
	}
	if appearanceIsDark(effectiveAppearance, systemDark) {
		options.BackgroundColour = application.NewRGB(18, 18, 18)
	}
	if useMica {
		options.BackgroundColour = application.NewRGBA(0, 0, 0, 0)
		options.BackgroundType = application.BackgroundTypeTranslucent
		options.Windows.BackdropType = application.Mica
		// Mica is a dynamic DWM material rather than a fixed colour. Leave the
		// native caption under Windows control so a solid custom title bar does
		// not cover the backdrop or its active/inactive treatment.
		options.Windows.CustomTheme = application.ThemeSettings{}
	}
	return options
}

func mainWindowOptions(startupLaunch, showWindowOnLaunch, useMica bool, appearanceMode config.AppearanceMode, systemDark bool) application.WebviewWindowOptions {
	return mainWindowOptionsForPlatform(runtime.GOOS, startupLaunch, showWindowOnLaunch, useMica, appearanceMode, systemDark)
}

func mainWindowOptionsForPlatform(osName string, startupLaunch, showWindowOnLaunch, useMica bool, appearanceMode config.AppearanceMode, systemDark bool) application.WebviewWindowOptions {
	options := baseWindowOptionsForPlatform(
		osName,
		mainWindowName, "Freehand", mainWindowURL,
		mainWindowWidth, mainWindowHeight, mainWindowMinWidth, mainWindowMinHeight,
		windowStartsHidden(startupLaunch, showWindowOnLaunch), useMica, appearanceMode, systemDark,
	)
	switch osName {
	case "windows":
		options.Frameless = true
		// Let Windows own hit testing for the custom caption buttons, including
		// the maximize button's Snap Layouts flyout. Retain resize borders,
		// rounded corners and the native shadow.
		options.Windows.NonClientRegionSupport = true
		options.Windows.WebView2CompositionHosting = true
	case "darwin":
		// Full-size content with native traffic lights. Frameless=true would
		// remove those controls; a native invisible drag strip would intercept
		// the command/menu buttons. The renderer supplies selective drag areas.
		options.Mac.TitleBar = application.MacTitleBarHiddenInset
		// Match the compact workspace header instead of letting AppKit choose
		// a taller toolbar with lower traffic-light placement.
		options.Mac.TitleBar.ToolbarStyle = application.MacToolbarStyleUnifiedCompact
	}
	return options
}

func aboutWindowOptions(useMica bool, appearanceMode config.AppearanceMode, systemDark bool) application.WebviewWindowOptions {
	return baseWindowOptions(
		aboutWindowName, "Freehand — About", aboutWindowURL,
		aboutWindowWidth, aboutWindowHeight, aboutWindowMinWidth, aboutWindowMinHeight,
		true, useMica, appearanceMode, systemDark,
	)
}

func historyDetailsWindowOptions(useMica bool, appearanceMode config.AppearanceMode, systemDark bool) application.WebviewWindowOptions {
	return baseWindowOptions(
		"transcription-details", "Freehand — Transcription details", "/index.html#transcription-details",
		640, 720, 480, 400,
		true, useMica, appearanceMode, systemDark,
	)
}

// chooseAudioFile is the only path from the interactive window to a stored
// audio capability. The full path stays inside Go; Service returns only the
// selected file's bounded metadata to the renderer.
func (a *App) chooseAudioFile() (string, error) {
	if a.wails == nil || a.wails.Dialog == nil {
		return "", nil
	}
	selection, err := a.wails.Dialog.OpenFileWithOptions(&application.OpenFileDialogOptions{
		Title:                   "Choose an audio file",
		ButtonText:              "Choose audio",
		CanChooseFiles:          true,
		CanChooseDirectories:    false,
		AllowsMultipleSelection: false,
		AllowsOtherFileTypes:    false,
		Filters: []application.FileFilter{{
			DisplayName: "Audio files",
			Pattern:     "*.flac;*.mp3;*.mp4;*.mpeg;*.mpga;*.m4a;*.ogg;*.wav;*.webm",
		}},
		Window: a.mainWindow.current(),
	}).PromptForSingleSelection()
	return normalizeDialogSelection(selection, err)
}

// chooseTranscriptSaveFile returns a user-authorized destination for the
// finished audio file transcript.
func (a *App) chooseTranscriptSaveFile(folder, name string) (string, error) {
	if a.wails == nil || a.wails.Dialog == nil {
		return "", nil
	}
	selection, err := a.wails.Dialog.SaveFileWithOptions(&application.SaveFileDialogOptions{
		Title:                "Save transcript",
		Message:              "Save this transcript as a text file.",
		Filename:             name,
		Directory:            a.saveFolder(folder),
		ButtonText:           "Save",
		CanCreateDirectories: true,
		Filters:              []application.FileFilter{{DisplayName: "Text", Pattern: "*.txt"}},
		Window:               a.mainWindow.current(),
	}).PromptForSingleSelection()
	return a.rememberSaveFolder(normalizeDialogSelection(selection, err))
}

// chooseSpeechSaveFile returns a user-authorized destination for the current
// in-memory TTS session. The service writes the canonical WAV only after this
// native dialog succeeds.
func (a *App) chooseSpeechSaveFile() (string, error) {
	if a.wails == nil || a.wails.Dialog == nil {
		return "", nil
	}
	selection, err := a.wails.Dialog.SaveFileWithOptions(&application.SaveFileDialogOptions{
		Title:                "Save generated speech",
		Message:              "Save the current generated speech as a WAV file.",
		Filename:             "freehand-speech-" + time.Now().Format("20060102-150405") + ".wav",
		Directory:            a.saveFolder(""),
		ButtonText:           "Save audio",
		CanCreateDirectories: true,
		AllowOtherFileTypes:  false,
		Filters: []application.FileFilter{{
			DisplayName: "WAV audio",
			Pattern:     "*.wav",
		}},
		Window: a.mainWindow.current(),
	}).PromptForSingleSelection()
	return a.rememberSaveFolder(normalizeDialogSelection(selection, err))
}

// saveFolder picks where a save dialog opens: the folder last saved to in this
// session, the one belonging to what is being saved, then Documents. Windows
// would otherwise start in the program's own folder. The native dialog fails on
// a folder that no longer exists, so those are passed over.
func (a *App) saveFolder(preferred string) string {
	a.saveMu.Lock()
	last := a.savedIn
	a.saveMu.Unlock()
	for _, folder := range []string{last, preferred, documentsFolder()} {
		if folder == "" {
			continue
		}
		if info, err := os.Stat(folder); err == nil && info.IsDir() {
			return folder
		}
	}
	return ""
}

func (a *App) rememberSaveFolder(path string, err error) (string, error) {
	if err == nil && path != "" {
		a.saveMu.Lock()
		a.savedIn = filepath.Dir(path)
		a.saveMu.Unlock()
	}
	return path, err
}

// normalizeDialogSelection converts native user cancellation into the empty,
// successful selection contract consumed by feature services. Wails v3 beta's
// Windows dialog implementation returns an internal, unexported sentinel with
// this stable message, so applications cannot use errors.Is against it yet.
func normalizeDialogSelection(selection string, err error) (string, error) {
	if err == nil {
		return selection, nil
	}
	if errors.Is(err, context.Canceled) || strings.EqualFold(strings.TrimSpace(err.Error()), "cancelled by user") {
		return "", nil
	}
	return "", err
}

// windowController owns the main window and the reveal path used by the
// tray, the global shortcut and a second launch. Reveal requests can arrive
// before the window exists, so they are remembered rather than dropped.
type windowController struct {
	mu      sync.RWMutex
	window  *application.WebviewWindow
	pending bool
}

// shellNavigation remembers native entry points until the main renderer has
// installed its listeners. It contains navigation only, never editor state.
type shellNavigation struct {
	mu           sync.Mutex
	runtimeReady bool
	event        string
	value        string
	pendingClose bool
}

// Dispatch stays under the same lock as the readiness transition so fresh
// requests cannot overtake startup replay. Emit must not re-enter navigation.
func (s *shellNavigation) request(event, value string, emit func(string, string)) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.runtimeReady {
		emit(event, value)
		return
	}
	if event == shellCloseEvent {
		s.pendingClose = true
		return
	}
	s.event, s.value = event, value
}
func (s *shellNavigation) ready(emit func(string, string)) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.runtimeReady = true
	if s.event != "" {
		emit(s.event, s.value)
		s.event, s.value = "", ""
	}
	if s.pendingClose {
		emit(shellCloseEvent, "")
		s.pendingClose = false
	}
}
func (a *App) emitShell(event, value string) {
	if window := a.mainWindow.current(); window != nil {
		window.EmitEvent(event, value)
	}
}
func (a *App) navigateShell(event, value string) {
	a.showMain()
	a.shell.request(event, value, a.emitShell)
}
func (a *App) requestShellClose() {
	a.shell.request(shellCloseEvent, "", a.emitShell)
}

// shellReady delivers queued native navigation after listener installation.
// Do not reset this from WindowRuntimeReady: in pinned Wails 3.2.0 the
// runtime sends that notification during module evaluation and native emit
// queues its callback asynchronously. It can run after this explicit handshake.
// A reload reset requires a renderer-generation protocol, not that event.
func (a *App) shellReady() { a.shell.ready(a.emitShell) }

func (w *windowController) current() application.Window {
	w.mu.RLock()
	defer w.mu.RUnlock()
	if w.window == nil {
		return nil
	}
	return w.window
}

// Reveal shows and focuses the main window. Closing the window hides it,
// so this is also the path back from a hidden window.
func (w *windowController) Reveal() {
	w.mu.RLock()
	window := w.window
	w.mu.RUnlock()
	if window != nil {
		window.Show()
		window.Restore()
		window.Focus()
		return
	}
	w.mu.Lock()
	w.pending = true
	w.mu.Unlock()
}

// visible reports whether the main window is on screen. A minimised window
// counts as hidden: nothing in it can be seen.
func (w *windowController) visible() bool {
	w.mu.RLock()
	window := w.window
	w.mu.RUnlock()
	return window != nil && window.IsVisible() && !window.IsMinimised()
}

// open reports whether a reusable auxiliary window is shown. Minimized still
// counts as open so another renderer can present an accurate focus action.
func (w *windowController) open() bool {
	w.mu.RLock()
	window := w.window
	w.mu.RUnlock()
	return window != nil && window.IsVisible()
}

func (w *windowController) Hide() {
	w.mu.Lock()
	window := w.window
	w.pending = false
	w.mu.Unlock()
	if window != nil {
		window.Hide()
	}
}

// attach installs the window and drains a reveal that arrived before it
// existed.
func (w *windowController) attach(window *application.WebviewWindow) {
	w.mu.Lock()
	w.window = window
	pending := w.pending
	w.pending = false
	w.mu.Unlock()
	if pending {
		go w.Reveal()
	}
}

// newMainWindow creates the normal interactive shell. Tray Quit is the
// authoritative shutdown path, so closing this window only hides it.
func (a *App) newMainWindow() {
	options := mainWindowOptions(
		a.opts.StartupLaunch,
		a.settings.ShowWindowOnLaunch,
		a.settings.UseMica,
		a.settings.AppearanceMode,
		a.wails.Env.IsDarkMode(),
	)
	a.applyMainWindowPlacement(&options)
	window := a.wails.Window.NewWithOptions(options)
	window.RegisterHook(events.Common.WindowClosing, func(event *application.WindowEvent) {
		a.persistMainWindowPlacement(window)
		event.Cancel()
		a.requestShellClose()
	})
	window.OnWindowEvent(events.Common.WindowLostFocus, func(*application.WindowEvent) {
		a.persistMainWindowPlacement(window)
	})
	window.OnWindowEvent(events.Common.WindowShow, func(*application.WindowEvent) {
		a.setMainWindowVisible(true)
	})
	window.OnWindowEvent(events.Common.WindowHide, func(*application.WindowEvent) {
		a.setMainWindowVisible(false)
		window.EmitEvent("shell:hidden")
	})
	window.OnWindowEvent(events.Common.WindowMinimise, func(*application.WindowEvent) {
		a.setMainWindowVisible(false)
	})
	window.OnWindowEvent(events.Common.WindowRestore, func(*application.WindowEvent) {
		a.setMainWindowVisible(true)
	})
	window.OnWindowEvent(events.Common.WindowUnMinimise, func(*application.WindowEvent) {
		a.setMainWindowVisible(true)
	})
	window.OnWindowEvent(events.Windows.WindowEndMove, func(*application.WindowEvent) {
		a.persistMainWindowPlacement(window)
	})
	window.OnWindowEvent(events.Windows.WindowEndResize, func(*application.WindowEvent) {
		a.persistMainWindowPlacement(window)
	})
	a.mainWindow.attach(window)
	a.setMainWindowVisible(a.mainWindow.visible())
}

func (a *App) setMainWindowVisible(visible bool) {
	a.mainVisible.Store(visible)
	a.tray.SetMainWindowVisible(visible)
}

// showSettings is the tray's entry into configuration. Settings is a pane of
// the main window rather than a window of its own, so this is navigation: the
// request still arrives exactly once, through the shell's ready handshake.
func (a *App) showSettings(section string) { _ = a.windowing.OpenSettings(section) }

func (a *App) revealSettings(section string) {
	a.hideTrayPopover()
	if section == "" {
		section = "general"
	}
	a.navigateShell(settingsOpenEvent, section)
}

// newAboutWindow creates a compact, hidden informational renderer. It has no
// editable draft, so its native close action can hide it immediately.
func (a *App) newAboutWindow() {
	window := a.wails.Window.NewWithOptions(aboutWindowOptions(
		a.settings.UseMica,
		a.settings.AppearanceMode,
		a.wails.Env.IsDarkMode(),
	))
	window.RegisterHook(events.Common.WindowClosing, func(event *application.WindowEvent) {
		a.hideAbout()
		event.Cancel()
	})
	a.aboutWindow.attach(window)
}

func (a *App) showAbout() {
	window := a.aboutWindow.current()
	if window != nil && !window.IsVisible() {
		a.centerAuxiliaryWindow(window)
	}
	a.aboutWindow.Reveal()
	if a.wails != nil {
		a.wails.Event.Emit(aboutVisibilityEvent, true)
	}
}

func (a *App) newHistoryDetailsWindow() {
	window := a.wails.Window.NewWithOptions(historyDetailsWindowOptions(
		a.settings.UseMica, a.settings.AppearanceMode, a.wails.Env.IsDarkMode(),
	))
	window.RegisterHook(events.Common.WindowClosing, func(event *application.WindowEvent) {
		event.Cancel()
		a.history.CloseDetails()
	})
	a.detailsWindow.attach(window)
}

func (a *App) showHistoryDetails() {
	window := a.detailsWindow.current()
	if window != nil && !window.IsVisible() {
		a.centerAuxiliaryWindow(window)
	}
	a.detailsWindow.Reveal()
}

func (a *App) applyMainWindowPlacement(options *application.WebviewWindowOptions) {
	if options == nil || a.mainPlacement == nil || a.wails == nil || a.wails.Screen == nil {
		return
	}
	bounds, screen, ok := windowstate.Resolve(
		*a.mainPlacement,
		a.wails.Screen.GetAll(),
		options.Width,
		options.Height,
		options.MinWidth,
		options.MinHeight,
	)
	if !ok || screen == nil {
		return
	}
	options.Width = bounds.Width
	options.Height = bounds.Height
	options.InitialPosition = application.WindowXY
	options.Screen = screen
	options.X = bounds.X - screen.WorkArea.X
	options.Y = bounds.Y - screen.WorkArea.Y
}

func (a *App) persistMainWindowPlacement(window application.Window) {
	if window == nil || a.windowState == nil || window.IsMinimised() || window.IsMaximised() || window.IsFullscreen() {
		return
	}
	screen, err := window.GetScreen()
	if err != nil || screen == nil {
		if err != nil {
			a.logger.Warn("window placement screen lookup failed", "error_kind", diagnostics.ErrorKind(err))
		}
		return
	}
	placement, ok := windowstate.Capture(window.Bounds(), screen)
	if !ok {
		return
	}
	if err := a.windowState.Save(placement); err != nil {
		a.logger.Warn("window placement save failed", "error_kind", diagnostics.ErrorKind(err))
	}
}

func (a *App) centerAuxiliaryWindow(window application.Window) {
	owner := a.mainWindow.current()
	if owner == nil || window == nil || owner.IsMinimised() {
		return
	}
	screen, err := owner.GetScreen()
	if err != nil || screen == nil {
		return
	}
	width, height := window.Size()
	window.SetBounds(windowstate.CenterOver(owner.Bounds(), width, height, screen.WorkArea))
}

func (a *App) hideAbout() {
	a.aboutWindow.Hide()
	if a.wails != nil {
		a.wails.Event.Emit(aboutVisibilityEvent, false)
	}
}
