// Package app is the composition root. It owns wiring and lifecycle only:
// every product decision lives in a cohesive feature package under internal.
package app

import (
	"errors"
	"io"
	"io/fs"
	"log/slog"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/tnware/freehand-stt/internal/activity"
	"github.com/tnware/freehand-stt/internal/buildinfo"
	"github.com/tnware/freehand-stt/internal/config"
	"github.com/tnware/freehand-stt/internal/connection"
	"github.com/tnware/freehand-stt/internal/diagnostics"
	"github.com/tnware/freehand-stt/internal/dictation"
	"github.com/tnware/freehand-stt/internal/filetranscription"
	"github.com/tnware/freehand-stt/internal/history"
	inputservice "github.com/tnware/freehand-stt/internal/input"
	runtimeui "github.com/tnware/freehand-stt/internal/managedruntime"
	overlayservice "github.com/tnware/freehand-stt/internal/overlay"
	nativeaudio "github.com/tnware/freehand-stt/internal/platform/audio"
	nativeinput "github.com/tnware/freehand-stt/internal/platform/input"
	nativekeyboard "github.com/tnware/freehand-stt/internal/platform/keyboard"
	nativeoverlay "github.com/tnware/freehand-stt/internal/platform/overlay"
	nativestartup "github.com/tnware/freehand-stt/internal/platform/startup"
	"github.com/tnware/freehand-stt/internal/postprocess"
	"github.com/tnware/freehand-stt/internal/releaseinfo"
	"github.com/tnware/freehand-stt/internal/resources"
	settingsservice "github.com/tnware/freehand-stt/internal/settings"
	"github.com/tnware/freehand-stt/internal/shortcut"
	"github.com/tnware/freehand-stt/internal/storage"
	traycontroller "github.com/tnware/freehand-stt/internal/tray"
	"github.com/tnware/freehand-stt/internal/tts"
	"github.com/tnware/freehand-stt/internal/updates"
	"github.com/tnware/freehand-stt/internal/windowing"
	"github.com/tnware/freehand-stt/internal/windowstate"
	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
	"github.com/wailsapp/wails/v3/pkg/updater"
	wailsgithub "github.com/wailsapp/wails/v3/pkg/updater/providers/github"
	"go.tnw.sh/freehand/inference"
	"go.tnw.sh/freehand/managedruntime"
)

const (
	applicationName      = "Freehand"
	statusEvent          = "dictation:status"
	fileStatusEvent      = "file-transcription:status"
	ttsStatusEvent       = "tts:status"
	settingsChangedEvent = "settings:changed"
	settingsOpenEvent    = "settings:open"
	voiceOpenEvent       = "voice:open"
	shellCloseEvent      = "shell:close-requested"
	aboutVisibilityEvent = "about:visibility"
)

// Options carries what only the main package can supply: the embedded assets
// and icons, which must be embedded from the module root.
type Options struct {
	Assets           fs.FS
	TrayIcon         []byte
	TrayDarkModeIcon []byte
	InstanceKey      [32]byte
	StartupLaunch    bool
	Release          releaseinfo.Info
	Development      bool
}

// App holds the assembled application. Construction is ordered so that nothing
// observable exists before the thing that publishes to it.
type App struct {
	nativeInput     io.Closer
	shutdownOnce    sync.Once
	sourcesOnce     sync.Once
	storage         *storage.Store
	opts            Options
	settings        config.Settings
	settingsService *settingsservice.Service
	managedRuntime  *managedruntime.Manager
	buildInfo       *buildinfo.Service
	connection      *connection.Service
	inputService    *inputservice.Service
	dictation       *dictation.Service
	history         *history.Service
	files           *filetranscription.Service
	tts             *tts.Service
	updates         *updates.Service
	windowing       *windowing.Service
	services        []application.Service
	audio           *nativeaudio.Capture
	playback        *nativeaudio.Playback
	hold            *nativekeyboard.HoldHook
	shortcuts       *shortcut.Controller
	capture         *nativekeyboard.ShortcutCapturer
	wails           *application.App
	mainWindow      *windowController
	trayPopover     *windowController
	shell           *shellNavigation
	aboutWindow     *windowController
	detailsWindow   *windowController
	outputWindow    *windowController
	windowState     *windowstate.Store
	mainPlacement   *windowstate.Placement
	mainVisible     atomic.Bool
	saveMu          sync.Mutex
	savedIn         string
	levels          *levelPump
	overlay         *overlayservice.Service
	tray            *traycontroller.Controller
	logger          *slog.Logger
	wailsLog        *slog.Logger
}

// New assembles the application without starting it.
func New(opts Options) (*App, error) {
	rootLogger := application.DefaultLogger(diagnostics.ApplicationLogLevel)
	logger := rootLogger.With("component", "app")
	a := &App{
		opts:          opts,
		mainWindow:    &windowController{},
		trayPopover:   &windowController{},
		shell:         &shellNavigation{},
		aboutWindow:   &windowController{},
		detailsWindow: &windowController{},
		outputWindow:  &windowController{},
		logger:        logger,
		wailsLog:      rootLogger.With("component", "wails"),
	}
	// Claim the single instance before opening anything it owns. A second launch
	// hands off and exits here, so it never touches the settings database.
	if !opts.StartupLaunch {
		yieldForeground(opts.Release.ProductIdentifier)
	}
	a.newWailsApp()
	store, err := storage.NewStore()
	if err != nil {
		return nil, err
	}
	settings, err := loadWhenReleased(store.Load, previousInstanceTimeout, previousInstancePoll)
	var settingsFailure *config.LoadFailure
	if err != nil {
		failure := config.LoadFailureFor(err)
		settingsFailure = &failure
		logger.Warn("settings load failed; recovery required", "error_kind", failure.Kind)
		settings = config.Default()
	}
	windowState, err := windowstate.NewStore()
	if err != nil {
		logger.Warn("window placement store unavailable; default placement used", "error_kind", diagnostics.ErrorKind(err))
	}
	var mainPlacement *windowstate.Placement
	if windowState != nil {
		placement, found, loadErr := windowState.Load()
		if loadErr != nil {
			logger.Warn("window placement load failed; default placement used", "error_kind", diagnostics.ErrorKind(loadErr))
		} else if found {
			mainPlacement = &placement
		}
	}

	a.storage = store
	a.settings = settings
	a.windowState = windowState
	a.mainPlacement = mainPlacement

	// The hold hook is referenced by the service before it exists, so
	// availability is reported through a closure that tolerates the gap.
	holdAvailability := func() (bool, string) {
		if a.hold == nil {
			return false, "Hold-to-talk is not initialized."
		}
		return a.hold.Available()
	}

	a.audio = &nativeaudio.Capture{}
	a.overlay = overlayservice.NewService(settings, func() nativeoverlay.LevelSource {
		return a.audio.NewLevelTap()
	}, rootLogger)
	a.capture = &nativekeyboard.ShortcutCapturer{}
	keys := store.STTCredentials()
	processingKeys := store.CleanupCredentials()
	ttsKeys := store.SpeechCredentials()
	client := inference.New()
	processor := postprocess.New(client, rootLogger.With("component", "postprocess"))
	nativeInput := nativeinput.NewInput(rootLogger.With("component", "insertion"))
	if closer, ok := any(nativeInput).(io.Closer); ok {
		a.nativeInput = closer
	}
	admission := activity.New(activity.Sources{
		DictationActive: func() bool { return dictation.Active(a.dictation) },
		FileActive:      func() bool { return filetranscription.Active(a.files) },
		StopPlayback: func() error {
			if a.tts == nil {
				return nil
			}
			return a.tts.Stop()
		},
	})
	a.updates = updates.NewService(opts.Release.Version, settings.CheckForUpdates, opts.Development, a.publishUpdateStatus, rootLogger)
	a.managedRuntime = managedruntime.NewManager(a.managedRuntimeOptions(storage.Directory(store), admission))
	transcripts := history.NewStore(settings.HistoryEnabled, nativeInput)
	a.settingsService = settingsservice.NewService(
		store, settings, keys, processingKeys, nativestartup.Startup{}, holdAvailability,
		a.applyShortcuts, a.applyOverlaySettings,
		transcripts.SetEnabled,
		func(next config.Settings) { filetranscription.ApplySettings(a.files, next) },
		a.publishSettings,
		rootLogger,
		settingsservice.WithConfigurationLoad(store, settingsFailure),
		settingsservice.WithManagedRuntimes(a.managedRuntime.ResolveFor, nil),
		settingsservice.WithManagedInventory(func(instances []managedruntime.Instance) (*managedruntime.InventoryReservation, error) {
			return a.managedRuntime.ReserveInstances(instances)
		}),
		settingsservice.WithHoldRetry(func() error {
			if err := admission.CheckShortcutCapture(); err != nil {
				return err
			}
			if a.shortcuts == nil {
				return errors.New("shortcut controller is not ready")
			}
			return a.shortcuts.RetryHold()
		}),
		settingsservice.WithTextToSpeechCredential(ttsKeys),
		settingsservice.WithVoiceCredential(store.VoiceCredentials()),
		settingsservice.WithUpdateChecks(func(enabled bool) { updates.ApplyEnabled(a.updates, enabled) }),
	)
	settingsSource := settingsservice.CurrentSource(a.settingsService)
	profileSource := settingsservice.RequestProfiles(a.settingsService)
	a.dictation = dictation.NewService(a.audio, nativeInput, client, processor, settingsSource, settingsservice.DictationProfiles(a.settingsService), transcripts, admission, a.publishStatus, rootLogger.With("component", "dictation"))
	a.files = filetranscription.NewService(settingsSource, profileSource, client, processor, transcripts, nativeInput, a.chooseAudioFile, a.chooseTranscriptSaveFile, a.publishFileStatus, a.publishFileDelta, admission, rootLogger)
	a.playback = &nativeaudio.Playback{}
	a.tts = tts.NewService(
		settingsservice.TextToSpeechProfiles(a.settingsService),
		client,
		a.playback,
		transcripts,
		&tts.TranscriptSources{
			File:  func() (string, error) { return filetranscription.PlaybackTranscript(a.files) },
			Voice: func(generation uint64) (string, error) { return dictation.PlaybackTranscript(a.dictation, generation) },
		},
		a.chooseSpeechSaveFile,
		admission,
		a.publishTTSStatus,
		rootLogger,
	)
	a.history = history.NewService(transcripts, history.DetailsWindow{
		Open: a.showHistoryDetails,
		Hide: a.detailsWindow.Hide,
		Changed: func() {
			if a.wails != nil {
				a.wails.Event.Emit(history.DetailsChangedEvent)
			}
		},
	})
	a.connection = connection.NewService(client, settingsservice.ConnectionResolver(a.settingsService), rootLogger)
	a.inputService = inputservice.NewService(a.audio, a.capture, a, admission, settingsSource, a.publishShortcutCapture, rootLogger)
	a.buildInfo = buildinfo.NewService(
		opts.Release.ProductName,
		opts.Release.Version,
		opts.Release.WindowsVersion,
		opts.Development,
	)
	a.windowing = windowing.NewService(
		a.revealSettings,
		a.shellReady,
		a.showAbout,
		a.hideAbout,
		a.aboutWindow.open,
	)
	// Settings lives in the main window, so its visibility is the main
	// window's and its ready handshake is the shell's.
	windowing.ConfigureMainWindow(a.windowing, a.mainWindow.open)
	a.configureProcessOutput()
	windowing.ConfigureTrayPopover(a.windowing, windowing.TrayPopoverNavigation{OpenMain: a.showMain, Hide: a.hideTrayPopover})
	a.services = []application.Service{
		application.NewService(a.buildInfo),
		application.NewService(resources.NewService()),
		application.NewService(a.history),
		application.NewService(a.settingsService),
		application.NewService(runtimeui.NewManager(a.managedRuntime)),
		application.NewService(a.connection),
		application.NewService(a.dictation),
		application.NewService(a.inputService),
		application.NewService(a.files),
		application.NewService(a.tts),
		application.NewService(a.updates),
		application.NewService(a.windowing),
		application.NewService(a.overlay),
	}
	a.hold = nativekeyboard.NewHoldHook(
		func() { _ = a.dictation.StartRecording(dictation.RecordingHold) },
		func() { _ = a.dictation.StopRecording() },
		func() { _ = a.dictation.Cancel() },
	)

	for _, service := range a.services {
		a.wails.RegisterService(service)
	}
	a.configureNativePermissions()
	a.configureDesktop()
	if err := a.configureUpdater(); err != nil {
		_ = store.Close()
		return nil, err
	}
	a.wails.OnShutdown(func() {
		admission.Close()
		a.stopNativeSources()
		a.persistMainWindowPlacement(a.mainWindow.current())
		a.tray.Close()
	})
	a.shortcuts = shortcut.New(a.wails.GlobalShortcut, a.hold, shortcut.Actions{
		Toggle:   a.toggleRecording,
		Show:     a.showMain,
		CopyLast: a.copyLast,
	})
	a.wails.Event.OnApplicationEvent(events.Common.ApplicationStarted, a.onStarted)
	a.installTray(rootLogger.With("component", "tray"))

	return a, nil
}

const (
	previousInstanceTimeout = 10 * time.Second
	previousInstancePoll    = 50 * time.Millisecond
)

// loadWhenReleased waits for a closing instance to release the settings
// database. Wails frees the single-instance claim before shutdown finishes, so
// reopening straight after Quit would otherwise report the settings as unusable
// and offer to reset them. Every other failure is returned immediately.
func loadWhenReleased(load func() (config.Settings, error), timeout, poll time.Duration) (config.Settings, error) {
	deadline := time.Now().Add(timeout)
	for {
		settings, err := load()
		if err == nil || config.LoadFailureFor(err).Kind != "locked" || !time.Now().Before(deadline) {
			return settings, err
		}
		time.Sleep(poll)
	}
}

func (a *App) configureUpdater() error {
	if a.opts.Development {
		return nil
	}
	provider, err := wailsgithub.New(wailsgithub.Config{
		Repository:    "tnware/freehand-stt",
		Prerelease:    strings.Contains(a.opts.Release.Version, "-"),
		ChecksumAsset: "SHA256SUMS",
		AssetMatcher:  freehandReleaseAsset,
	})
	if err != nil {
		return err
	}
	if err := a.wails.Updater.Init(updater.Config{
		CurrentVersion: a.opts.Release.Version,
		Providers:      []updater.Provider{provider},
		Window: &updater.BuiltinWindow{
			CSS: updaterWindowCSS,
			Options: updater.WindowOptions{
				Title: "Freehand — Software Update",
			},
		},
	}); err != nil {
		return err
	}
	updates.Configure(a.updates, a.wails.Updater)
	a.wails.Event.On(updater.EventUserSkip, func(*application.CustomEvent) { updates.Skipped(a.updates) })
	return nil
}

func freehandReleaseAsset(request updater.CheckRequest, assets []wailsgithub.ReleaseAsset) int {
	extension := ""
	switch strings.ToLower(request.Platform) {
	case "windows":
		extension = ".exe"
	case "darwin":
		extension = ".zip"
	default:
		return -1
	}
	expected := "freehand-" + strings.ToLower(request.Platform) + "-" + strings.ToLower(request.Arch) + extension
	for index, asset := range assets {
		if strings.EqualFold(asset.Name, expected) {
			return index
		}
	}
	return -1
}

// updaterWindowCSS repeats the neutral palette from frontend/src/app.css, which
// the updater window does not load.
const updaterWindowCSS = `
:root {
  --bg: #fafafa;
  --surface: #ffffff;
  --surface-2: #f0f0ef;
  --fg: #1b1b1a;
  --fg-dim: #5f5f5c;
  --fg-faint: #5f5f5c;
  --border: rgb(0 0 0 / 10%);
  --accent: #2b2b29;
  --accent-fg: #ffffff;
  --accent-dim: rgb(0 0 0 / 7%);
  --success: #0f7a4f;
  --radius: 12px;
  --radius-sm: 8px;
}
.u__notes a { text-decoration: underline; }
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #1f1f1f;
    --surface: #272727;
    --surface-2: #303030;
    --fg: #f1f1ef;
    --fg-dim: #a3a3a0;
    --fg-faint: #a3a3a0;
    --border: rgb(255 255 255 / 9%);
    --accent: #e9e9e6;
    --accent-fg: #161616;
    --accent-dim: rgb(255 255 255 / 9%);
    --success: #56c7a0;
  }
}
`

// Run starts the application and blocks until it quits, then unwinds the
// resources that outlive the Wails run loop.
func (a *App) Run() error {
	defer a.closeResources()
	defer a.stopNativeSources()
	started := time.Now()
	a.logger.Info("application run started")
	runErr := a.wails.Run()
	if runErr != nil {
		a.logger.Error("application run failed", "duration_ms", time.Since(started).Milliseconds(), "error_kind", diagnostics.ErrorKind(runErr))
	} else {
		a.logger.Info("application run completed", "duration_ms", time.Since(started).Milliseconds(), "outcome", "stopped")
	}
	return runErr
}

func (a *App) newWailsApp() {
	name := a.opts.Release.ProductName
	if name == "" {
		name = applicationName
	}
	a.wails = application.New(application.Options{
		Name:        name,
		Description: "Speech to text, anywhere you type.",
		Logger:      a.wailsLog,
		LogLevel:    diagnostics.ApplicationLogLevel,
		Assets: application.AssetOptions{
			Handler:        application.AssetFileServerFS(a.opts.Assets),
			DisableLogging: true,
		},
		Windows:      application.WindowsOptions{DisableQuitOnLastWindowClosed: true},
		Mac:          application.MacOptions{ApplicationShouldTerminateAfterLastWindowClosed: false},
		PostShutdown: a.closeResources,
		SingleInstance: &application.SingleInstanceOptions{
			UniqueID:      a.opts.Release.ProductIdentifier,
			EncryptionKey: a.opts.InstanceKey,
			OnSecondInstanceLaunch: func(data application.SecondInstanceData) {
				// A second launch reveals the main shell instead of starting another
				// recorder, unless Windows started it at sign-in.
				if !StartupRequested(data.Args) {
					a.showMain()
				}
			},
		},
	})
}

// onStarted brings up the surfaces that must not touch the Windows message
// loop before Wails owns it. Each failure is degraded, never fatal.
func (a *App) onStarted(*application.ApplicationEvent) {
	if !a.settingsService.GetSettings().Configuration.RecoveryRequired {
		if err := (nativestartup.Startup{}).Set(a.settings.StartWithWindows); err != nil {
			a.logger.Warn("startup registration reconciliation failed", "error_kind", diagnostics.ErrorKind(err))
		}
	}

	a.logger.Info("application started")
	a.tray.Start()
	// Wails populates the screen manager as part of Run, before this event.
	// Creating windows here lets their initial options target a real display
	// without post-creation movement or a visible placement correction.
	a.newMainWindow()
	a.newTrayPopoverWindow()
	a.newAboutWindow()
	a.newHistoryDetailsWindow()
	a.newProcessOutputWindow()
	a.tray.ApplyDictation(dictation.Snapshot(a.dictation))
	a.tray.ApplyFile(a.files.CurrentFileTranscription())
	overlayservice.Start(a.overlay)
	a.levels = newLevelPump(a.audio.NewLevelTap(), a.emitLevel, a.levelsWanted)
	go a.levels.run()
	if err := a.shortcuts.Start(a.settings); err != nil {
		a.logger.Warn("global shortcut unavailable", "error_kind", diagnostics.ErrorKind(err))
	}
}

func (a *App) applyOverlaySettings(settings config.Settings) {
	overlayservice.ApplySettings(a.overlay, settings)
}

// publishStatus fans dictation state out to the renderer and passive overlay.
func (a *App) publishStatus(status dictation.Status) {
	if a.tray != nil {
		a.tray.ApplyDictation(status)
	}
	if a.wails != nil {
		a.wails.Event.Emit(statusEvent, status)
	}
	overlayservice.ApplyStatus(a.overlay, status)
	a.turnToDictation(status)
}

// turnToDictation puts the Voice page behind a hidden window when a dictation
// ends there with something to read or copy, because the overlay and tray then
// say to open Freehand. A page someone can see is never changed.
func (a *App) turnToDictation(status dictation.Status) {
	if status.State == dictation.Failed && !a.mainVisible.Load() {
		a.shell.request(voiceOpenEvent, "", a.emitShell)
	}
}

func (a *App) publishFileStatus(status filetranscription.FileTranscriptionStatus) {
	if a.tray != nil {
		a.tray.ApplyFile(status)
	}
	if a.wails != nil {
		a.wails.Event.Emit(fileStatusEvent, status)
	}
}

func (a *App) publishTTSStatus(status tts.Status) {
	if a.wails != nil {
		a.wails.Event.Emit(ttsStatusEvent, status)
	}
}

func (a *App) publishUpdateStatus(status updates.Status) {
	if a.tray != nil {
		a.tray.SetUpdateAvailable(status.State == updates.StateAvailable)
	}
	if a.wails != nil {
		a.wails.Event.Emit(updates.StatusEvent, status)
	}
}

func (a *App) publishFileDelta(delta filetranscription.FileTranscriptionDelta) {
	if a.wails != nil {
		a.wails.Event.Emit(filetranscription.DeltaEvent, delta)
	}
}

func (a *App) publishShortcutCapture(progress inputservice.ShortcutCaptureProgress) {
	if a.wails != nil {
		a.wails.Event.Emit(inputservice.ShortcutCaptureProgressEvent, progress)
	}
}

func (a *App) publishSettings(settings settingsservice.SettingsDTO) {
	if a.wails != nil {
		a.wails.Event.Emit(settingsChangedEvent, settings)
	}
	dictation.ForgetRejection(a.dictation, nil)
}

// applyShortcuts gives the settings transaction an exact native rollback.
func (a *App) applyShortcuts(settings config.Settings) (func() error, error) {
	if a.shortcuts == nil {
		return nil, nil
	}
	return a.shortcuts.ConfigureWithRollback(settings)
}

// Suspend and Resume implement input.ShortcutCaptureGuard. Recording a new
// chord requires the global shortcuts to be released first, or the shortcut
// being recorded would fire instead of being captured. The controller is built
// after the service, so both tolerate being called before it exists.
func (a *App) Suspend() error {
	if a.shortcuts == nil {
		return errors.New("shortcut controller is not ready")
	}
	return a.shortcuts.Suspend()
}

func (a *App) Resume() error {
	if a.shortcuts == nil {
		return errors.New("shortcut controller is not ready")
	}
	return a.shortcuts.Resume()
}

// copyLast is the global copy shortcut.
func (a *App) copyLast() {
	if err := dictation.CopyLast(a.dictation); err != nil {
		a.logger.Warn("copying the last dictation failed", "error_kind", diagnostics.ErrorKind(err))
	}
}

// toggleRecording is the global toggle shortcut. It never cancels an in-flight
// transcription; only idle and failed states may start a new recording.
func (a *App) toggleRecording() {
	switch dictation.Snapshot(a.dictation).State {
	case dictation.Recording:
		_ = a.dictation.StopRecording()
	case dictation.Idle, dictation.Failed:
		_ = a.dictation.StartRecording(dictation.RecordingToggle)
	}
}
