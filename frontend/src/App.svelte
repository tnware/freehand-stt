<script lang="ts">
  import PaletteIcon from "@lucide/svelte/icons/palette";
  import SparklesIcon from "@lucide/svelte/icons/sparkles";
  import CopyIcon from "@lucide/svelte/icons/copy";
  import SquareIcon from "@lucide/svelte/icons/square";
  import MicIcon from "@lucide/svelte/icons/mic";
  import EraserIcon from "@lucide/svelte/icons/eraser";
  import FileAudioIcon from "@lucide/svelte/icons/file-audio";
  import InfoIcon from "@lucide/svelte/icons/info";
  import PowerIcon from "@lucide/svelte/icons/power";
  import PanelBottomIcon from "@lucide/svelte/icons/panel-bottom";
  import PanelLeftIcon from "@lucide/svelte/icons/panel-left";
  import { Purpose } from "$bindings/savedconnection";
  import { windowMaterial } from "$lib/platform";
  import { onMount, tick, untrack } from "svelte";
  import { Application, Events, Window } from "@wailsio/runtime";
  import type { ConnectionManagerRequest } from "$bindings/windowing";
  import { ModeWatcher, setMode } from "mode-watcher";
  import * as WindowingService from "$bindings/windowing/service";
  import ActivityRail from "$lib/components/shell/ActivityRail.svelte";
  import TitleBar from "$lib/components/shell/TitleBar.svelte";
  import TitleBarMenu, {
    type TitleMenu,
  } from "$lib/components/shell/TitleBarMenu.svelte";
  import WorkbenchFrame from "$lib/components/shell/WorkbenchFrame.svelte";
  import WorkbenchPanel from "$lib/components/shell/WorkbenchPanel.svelte";
  import PlaybackBar from "$lib/components/home/PlaybackBar.svelte";
  import Notifications from "$lib/components/shell/Notifications.svelte";
  import type { Message } from "$lib/utils/messages";
  import {
    WorkbenchLayout,
    provideWorkbenchLayout,
  } from "$lib/workbench-layout.svelte";
  import HomeScreen from "$lib/components/home/HomeScreen.svelte";
  import StatusBar from "$lib/components/shell/StatusBar.svelte";
  import SettingsPane from "$lib/components/settings/SettingsPane.svelte";
  import HistoryPane from "$lib/components/history/HistoryPane.svelte";
  import RuntimesPane from "$lib/components/runtimes/RuntimesPane.svelte";
  import CommandPalette, {
    type Command,
  } from "$lib/components/shell/CommandPalette.svelte";
  import {
    PANES,
    isWorkflowPane,
    workflowBlockedReason,
    type PaneID,
    type WorkflowPane,
  } from "$lib/panes";
  import { SETTINGS_KEYWORDS, SETTINGS_SECTIONS } from "$lib/navigation";
  import {
    GENERAL_SECTIONS,
    WORKFLOW_SECTIONS,
    configurationRealm,
  } from "$lib/configuration-realms";
  import { shortcutText } from "$lib/utils/shortcuts";
  import { canToggleRecording, isFailure, isRecording } from "$lib/utils/status";
  import { managedVoiceAvailability } from "$lib/utils/voiceCaptureAvailability";
  import { ShellNavigation } from "$lib/shell-navigation.svelte";
  import ConfigurationRecoveryDialog from "$lib/components/settings/ConfigurationRecoveryDialog.svelte";
  import type { SettingsSectionID } from "$lib/navigation";
  import {
    FileTranscriptionPhase,
    State,
    TTSPhase,
    TTSSource,
    AppearanceMode,
  } from "$lib/state";
  import { levels } from "$lib/stores/levels.svelte";
  import { shortcutCapture } from "$lib/stores/shortcutCapture.svelte";
  import {
    session as defaultSession,
    type Session,
  } from "$lib/stores/session.svelte";
  import { subscribeSessionEvents } from "$lib/stores/session-events";
  import { pageAppearanceMode } from "$lib/appearance";
  import {
    taskConnectionStatus,
    taskConnectionDetails,
    withRequestFailure,
  } from "$lib/utils/connection";

  /** Places that are settings pages too, so they are found by the same words. */
  const PANE_SECTION: Partial<Record<PaneID, SettingsSectionID>> = {
    connections: "connections",
    runtimes: "local-runtime",
  };

  let { session = defaultSession }: { session?: Session } = $props();
  const navigation = new ShellNavigation();
  const layout = new WorkbenchLayout();
  provideWorkbenchLayout(layout);
  let layoutRestored = $state(false);
  onMount(() => {
    layout.restore();
    layoutRestored = true;
  });
  $effect(() => {
    if (layoutRestored) layout.save();
  });
  /** Non-workflow places. Null means a workflow chain is on screen. */
  let auxPane = $state<
    "connections" | "runtimes" | "history" | "settings" | null
  >(null);
  let inspectorOpen = $state(false);
  let inspectorRealm = $state<PaneID>("voice");
  let aboutOpen = $state(false);
  let configuration = $state<SettingsPane>();
  let alive = true;
  let navigationGeneration = 0;
  let inputMode = $state("voice");
  let now = $state(Date.now());
  const footerConnection = $derived(
    taskConnectionDetails(inputMode, session.editor),
  );
  const lastRequestFailure = $derived.by(() => {
    if (inputMode === "voice") {
      const status = session.dictation.status;
      return isFailure(status) && !status.startRejected
        ? (status.message ?? null)
        : null;
    }
    if (inputMode === "file")
      return session.files.status.phase ===
        FileTranscriptionPhase.FileTranscriptionFailed
        ? (session.files.status.message ?? null)
        : null;
    return session.speech.status.phase === TTSPhase.Failed
      ? (session.speech.status.message ?? null)
      : null;
  });
  const footerStatus = $derived(
    withRequestFailure(
      taskConnectionStatus(inputMode, session.editor, now),
      footerConnection,
      lastRequestFailure,
    ),
  );
  /** The shortcut cannot record until Voice's own local model is running. */
  const voiceUnavailable = $derived.by((): {
    label: string;
    attention: boolean;
  } => {
    const id =
      session.editor.applied?.voiceTranscription.managedInstanceID ?? "";
    if (!id) {
      const { missing } = taskConnectionDetails("voice", session.editor);
      return {
        label:
          missing === "model"
            ? "Choose a model"
            : missing === "server"
              ? "Choose a server"
              : "",
        attention: false,
      };
    }
    return managedVoiceAvailability(session.runtime.statusFor(id)?.status, now, {
      pending: session.runtime.pendingFor(id),
      busy: session.runtime.isBusy(id),
      checking: session.runtime.loading || !session.runtime.providers.length,
      error: session.runtime.errorFor(id),
    });
  });
  // Endpoint freshness only needs a coarse tick, but the status bar now shows
  // a running clock, so pay for the fast timer only while capture is live.
  $effect(() => {
    const interval = voiceActive ? 1_000 : 30_000;
    const timer = setInterval(() => (now = Date.now()), interval);
    return () => clearInterval(timer);
  });

  // Auxiliary pages retain the workflow the user came from. Runtime setup
  // returns there only after the user explicitly chooses its connection.
  const runtimeWorkflow = $derived(
    isWorkflowPane(inputMode) ? inputMode : "voice",
  );
  const activePane = $derived<PaneID>(
    auxPane === null ? (inputMode as PaneID) : auxPane,
  );
  const settingsOpen = $derived(
    auxPane === "settings" || auxPane === "connections",
  );
  const configurationOpen = $derived(settingsOpen || inspectorOpen);
  const configurationEditing = $derived(
    settingsOpen ||
      (inspectorOpen &&
        (session.editor.dirty ||
          session.editor.saving ||
          session.editor.quickSettingsPending.length > 0 ||
          session.editor.connectionDraft !== null ||
          shortcutCapture.capturing ||
          layout.notificationsPaused)),
  );
  const configurationSections = $derived(
    inspectorOpen
      ? inspectorRealm === "history"
        ? ["history" as const]
        : WORKFLOW_SECTIONS[
            isWorkflowPane(inspectorRealm) ? inspectorRealm : "voice"
          ]
      : auxPane === "connections"
        ? ["connections" as const]
        : GENERAL_SECTIONS,
  );
  const recentPanelHidden = $derived(
    (inspectorOpen ||
      auxPane === "runtimes" ||
      auxPane === "connections" ||
      auxPane === "history") &&
      layout.tab === "recent",
  );
  const panelAvailable = $derived(
    auxPane !== "settings" && !recentPanelHidden,
  );
  const bottomAvailable = $derived(
    panelAvailable &&
      layout.bottomAvailable.current &&
      !layout.bottomSuppressed,
  );
  const composerVisible = $derived(auxPane === null && inputMode === "tts");
  const primaryAvailable = $derived(
    Boolean(layout.sidebars[auxPane ?? "workflow"]),
  );
  const messages = $derived.by(() => {
    const items: Message[] = [];
    if (layout.notificationsPaused) return items;
    if (session.messages.info)
      items.push({
        id: "info",
        tone: "info",
        source: "system",
        text: session.messages.info,
        onDismiss: () => session.messages.dismissInfo(),
      });
    const speechFailureVisible =
      session.speech.status.phase === TTSPhase.Failed &&
      session.messages.isSpeechFailure(session.speech.status.generation);
    if (session.messages.error && !speechFailureVisible && !layout.errorOwned)
      items.push({
        id: "error",
        tone: "error",
        source: "action",
        text: session.messages.error,
        onDismiss: () => session.messages.dismissError(),
      });
    if (session.messages.notice)
      items.push({
        id: "notice",
        tone: "success",
        source: "action",
        text: session.messages.notice,
        onDismiss: () => session.messages.dismissNotice(),
      });
    return items;
  });

  function selectPane(id: PaneID) {
    if (workflowBlockedReason(id, voiceActive, fileWorking)) return;
    navigationGeneration++;
    if (id === "settings") return openSettings("general");
    if (id === "connections") return openSettings("connections");
    leaveSettings(() => {
      if (isWorkflowPane(id)) {
        auxPane = null;
        inputMode = id;
      } else auxPane = id;
    });
  }

  function leaveSettings(action: () => void) {
    const finish = () => {
      inspectorOpen = false;
      navigation.done();
      action();
    };
    if (configurationOpen && configuration) configuration.requestClose(finish);
    else finish();
  }

  const fileWorking = $derived(
    session.files.starting ||
      session.files.status.phase ===
        FileTranscriptionPhase.FileTranscriptionUploading ||
      session.files.status.phase ===
        FileTranscriptionPhase.FileTranscriptionProcessing ||
      session.files.status.phase ===
        FileTranscriptionPhase.FileTranscriptionStreaming ||
      session.files.status.phase ===
        FileTranscriptionPhase.FileTranscriptionCancelling,
  );
  const voiceActive = $derived(
    session.dictation.status.state !== State.Idle &&
      session.dictation.status.state !== State.Failed,
  );

  const runtimeWorkBusy = $derived(
    voiceActive ||
      fileWorking ||
      session.speech.submitting ||
      session.speech.previewing ||
      session.speech.listening !== null ||
      session.speech.status.phase === TTSPhase.Generating,
  );

  // The same shutdown the tray uses, once unsaved edits are settled.
  function quit() {
    leaveSettings(() => {
      void Application.Quit().catch((cause) => session.messages.fail(cause));
    });
  }

  let commandsOpen = $state(false);
  const macOS = $derived(session.editor.applied?.platform === "darwin");

  const fileRuntimeID = $derived(session.editor.applied?.managedInstanceID);
  const fileSelectionBlocked = $derived(
    voiceActive ||
      fileWorking ||
      (!!fileRuntimeID && session.runtime.isBusy(fileRuntimeID)) ||
      session.files.selectionBusy ||
      [TTSPhase.Generating, TTSPhase.Playing, TTSPhase.Paused].includes(
        session.speech.status.phase,
      ),
  );
  function chooseAudioFileFromMenu() {
    if (fileSelectionBlocked) return;
    navigationGeneration++;
    leaveSettings(() => {
      if (fileSelectionBlocked) return;
      auxPane = null;
      inputMode = "file";
      void session.files.chooseAudioFile();
    });
  }
  // Everything the rail and the chain already expose, addressed by name. No
  // command here can do something the interface cannot.
  const commands = $derived<Command[]>([
    ...PANES.map((pane) => ({
      id: `go:${pane.id}`,
      group: "Go to",
      label: pane.label,
      icon: pane.icon,
      keywords: PANE_SECTION[pane.id]
        ? SETTINGS_KEYWORDS[PANE_SECTION[pane.id]!]
        : pane.short,
      disabled: !!workflowBlockedReason(pane.id, voiceActive, fileWorking),
      run: () => selectPane(pane.id),
    })),
    {
      id: "dictation:toggle",
      icon: isRecording(session.dictation.status) ? SquareIcon : MicIcon,
      group: "Dictation",
      label: isRecording(session.dictation.status)
        ? "Stop recording"
        : "Start recording",
      keywords: "dictate talk speak",
      detail: shortcutText(
        session.editor.applied?.toggleShortcut ?? "",
        session.editor.applied?.platform,
      ),
      disabled: !canToggleRecording(session.dictation.status, fileWorking),
      run: () => void session.dictation.toggleRecording(),
    },
    {
      id: "dictation:copy",
      icon: CopyIcon,
      group: "Dictation",
      label: "Copy the last dictation",
      keywords: "transcript text clipboard paste",
      disabled: voiceActive || !session.dictation.status.transcript,
      run: () =>
        void session.dictation.copyCurrent().then((copied) => {
          if (copied) session.messages.announce("Copied.");
        }),
    },
    {
      id: "dictation:clear",
      icon: EraserIcon,
      group: "Dictation",
      label: "Clear the last dictation",
      keywords: "transcript text remove delete",
      disabled: voiceActive || !session.dictation.status.transcript,
      run: () => void session.dictation.clearCurrent(),
    },
    {
      id: "file:open",
      icon: FileAudioIcon,
      group: "Audio file",
      label: "Open audio file…",
      keywords: "transcribe choose import",
      disabled: fileSelectionBlocked,
      run: chooseAudioFileFromMenu,
    },
    {
      id: "file:copy",
      icon: CopyIcon,
      group: "Audio file",
      label: "Copy the file transcript",
      keywords: "text clipboard paste",
      disabled: fileWorking || !session.files.status.canCopy,
      run: () =>
        void session.files.copyFileTranscript().then((copied) => {
          if (copied) session.messages.announce("Copied.");
        }),
    },
    ...(
      [
        ["system", "System", AppearanceMode.AppearanceModeSystem],
        ["light", "Light", AppearanceMode.AppearanceModeLight],
        ["dark", "Dark", AppearanceMode.AppearanceModeDark],
      ] as const
    ).map(([id, name, appearanceMode]) => ({
      id: `appearance:${id}`,
      icon: PaletteIcon,
      group: "Appearance",
      label: `Color mode: ${name}`,
      keywords: "theme appearance colour",
      disabled:
        !session.editor.applied ||
        session.editor.applied.micaActive ||
        session.editor.applied.useMica ||
        session.editor.applied.appearanceMode === appearanceMode ||
        session.editor.dirty ||
        session.editor.saving ||
        session.editor.quickSettingsPending.length > 0 ||
        !!session.editor.applied.configuration.recoveryRequired,
      run: () =>
        void session.editor.updateQuickSettings(
          { appearanceMode },
          "appearance",
        ),
    })),
    {
      id: "cleanup:toggle",
      icon: SparklesIcon,
      group: "Cleanup",
      label: session.editor.applied?.postProcessing.enabled
        ? "Turn cleanup off"
        : "Turn cleanup on",
      keywords: "post processing tidy rewrite s1-mini",
      detail: session.editor.applied?.postProcessing.model ?? "",
      disabled:
        !session.editor.applied ||
        configurationEditing ||
        session.editor.saving ||
        session.editor.quickSettingsPending.length > 0 ||
        !!session.editor.applied.configuration.recoveryRequired,
      run: () =>
        void session.editor.updateQuickSettings(
          {
            postProcessing: {
              enabled: !session.editor.applied?.postProcessing.enabled,
            },
          },
          "processing-enabled",
        ),
    },
    // Servers and local models are places already listed above.
    ...SETTINGS_SECTIONS.filter(
      ({ id }) => id !== "connections" && id !== "local-runtime",
    ).map((section) => ({
      id: `settings:${section.id}`,
      group: "Settings",
      label:
        section.group === "workflows" || section.group === "application"
          ? `${section.label} settings`
          : section.label,
      icon: section.icon,
      keywords: SETTINGS_KEYWORDS[section.id],
      description: section.blurb,
      run: () => openSettings(section.id),
    })),
    {
      id: "layout:primary",
      icon: PanelLeftIcon,
      group: "Layout",
      label: "Toggle primary sidebar",
      keywords: "left sidebar show hide",
      disabled: !primaryAvailable,
      run: () => layout.togglePrimary(),
    },
    {
      id: "layout:bottom",
      icon: PanelBottomIcon,
      group: "Layout",
      label: "Toggle bottom panel",
      keywords: "panel show hide recent output diagnostics",
      disabled: !bottomAvailable,
      run: () => layout.toggleBottom(),
    },
    {
      id: "app:about",
      icon: InfoIcon,
      group: "Freehand",
      label: "About Freehand",
      keywords: "version check for updates licenses help",
      run: openAbout,
    },
    {
      // Closing only hides the window; local models keep running.
      id: "app:quit",
      icon: PowerIcon,
      group: "Freehand",
      label: "Quit Freehand",
      keywords: "exit close stop",
      run: quit,
    },
  ]);

  const titleMenus = $derived<TitleMenu[]>([
    {
      id: "file",
      label: "File",
      groups: [
        [
          {
            id: "file:open",
            label: "Open audio file…",
            disabled: fileSelectionBlocked,
            run: chooseAudioFileFromMenu,
          },
        ],
        [
          {
            id: "file:connections",
            label: "Servers",
            run: () => openSettings("connections"),
          },
          {
            id: "file:settings",
            label: "Settings",
            run: () => openSettings("general"),
          },
        ],
        [
          {
            id: "file:close",
            label: "Close window",
            shortcut: "Alt+F4",
            run: () =>
              void Window.Close().catch((cause) =>
                session.messages.fail(cause),
              ),
          },
          { id: "file:quit", label: "Quit Freehand", run: quit },
        ],
      ],
    },
    {
      id: "view",
      label: "View",
      groups: [
        [
          {
            id: "view:commands",
            label: "Command palette…",
            shortcut: "Ctrl+K",
            run: () => {
              commandsOpen = true;
            },
          },
        ],
        commands.filter((command) => command.group === "Go to"),
        commands
          .filter((command) => command.group === "Layout")
          .map((command) => ({
            ...command,
            checked:
              command.id === "layout:primary"
                ? layout.primaryVisible && primaryAvailable
                : bottomAvailable && layout.bottomVisible,
            shortcut:
              command.id === "layout:primary"
                ? "Ctrl+B"
                : "Ctrl+J",
          })),
      ],
    },
    {
      id: "help",
      label: "Help",
      groups: [[{ id: "help:about", label: "About Freehand", run: openAbout }]],
    },
  ]);

  $effect(() => {
    document.documentElement.dataset.material = windowMaterial(
      session.editor.applied,
    );
    // A choice in Settings shows at once; discarding it changes back.
    const mode = pageAppearanceMode(
      session.editor.draft ?? session.editor.applied,
    );
    untrack(() => setMode(mode));
  });

  // Managed metadata waits for model loading, then refreshes once per runtime
  // lifecycle. Manual endpoint failures stay stable until an explicit retry.
  $effect(() => {
    const settings = session.editor.applied;
    if (settings?.setupCompleted && inputMode === "file")
      void session.editor.ensureConnectionMetadata(Purpose.Transcription);
  });
  $effect(() => {
    if (inputMode === "voice")
      void session.editor.ensureConnectionMetadata(Purpose.Voice);
  });
  $effect(() => {
    const settings = session.editor.applied;
    if (
      settings?.setupCompleted &&
      settings.textToSpeech.enabled &&
      inputMode === "tts"
    )
      void session.editor.ensureConnectionMetadata(Purpose.Speech);
  });

  onMount(() => {
    const offSession = subscribeSessionEvents(
      session,
      Events.On,
      (status, previous) => {
        if (
          (status.state === State.Recording) !==
          (previous.state === State.Recording)
        )
          levels.reset();
      },
    );
    // Go only sends these while recording and while this window is on screen,
    // so there is no stream to pay for the rest of the time.
    const offLevel = Events.On("dictation:level", (event: { data: number }) => {
      levels.push(event.data);
    });

    const offSecondInstance = Events.On("app:second-instance-revealed", () => {
      session.messages.reportInfo(
        "Freehand is already running — that launch revealed this window instead of starting a second recorder.",
      );
    });
    // The tray's Settings entry is now main-window navigation, carrying the
    // section it asked for.
    const offSettings = Events.On("settings:open", () => {
      void takeSettingsRequest();
    });
    const offTask = Events.On(
      "workspace:select-task",
      (event: { data: string }) => {
        if (isWorkflowPane(event.data)) selectPane(event.data);
      },
    );
    // Workspace shortcuts are local to this window; native dictation shortcuts
    // remain owned by Go.
    function commandKey(event: KeyboardEvent) {
      if (shortcutCapture.capturing || layout.notificationsPaused) return;
      const key = event.key.toLowerCase();
      if (!["k", "b", "j"].includes(key) || event.defaultPrevented) return;
      if (
        (macOS
          ? !event.metaKey || event.ctrlKey
          : !event.ctrlKey || event.metaKey) ||
        event.shiftKey ||
        event.repeat ||
        event.isComposing
      )
        return;
      if (event.altKey) return;
      if (key === "j" && !bottomAvailable) return;
      if (key === "b" && !primaryAvailable) return;
      event.preventDefault();
      if (key === "k") commandsOpen = !commandsOpen;
      else if (key === "j") layout.toggleBottom();
      else layout.togglePrimary();
    }
    window.addEventListener("keydown", commandKey);
    // Coming back after plugging a microphone in should be enough.
    const focused = () => void session.editor.recheckDevices();
    window.addEventListener("focus", focused);

    const offClose = Events.On("shell:close-requested", () => {
      navigationGeneration++;
      leaveSettings(() => {
        void Window.Hide()
          .then(hidden)
          .catch((cause) => {
            if (alive) session.messages.fail(cause);
          });
      });
    });
    const offHidden = Events.On("shell:hidden", hidden);
    const offAboutVisibility = Events.On(
      "about:visibility",
      (event: { data: boolean }) => {
        aboutOpen = event.data;
      },
    );

    void WindowingService.AboutVisible()
      .then((visible) => {
        if (alive) aboutOpen = visible;
      })
      .catch((cause) => {
        if (alive) session.messages.reportFailure(String(cause));
      });
    void session
      .load()
      .catch((cause) => {
        if (alive) session.messages.fail(cause);
      })
      .then(() => {
        if (!alive) return;
        setMode(pageAppearanceMode(session.editor.applied));
        void WindowingService.ShellReady().catch((cause) => {
          if (alive) session.messages.fail(cause);
        });
      });
    return () => {
      alive = false;
      offSession();
      // The default session belongs to this WebView, not a component mount.
      // Svelte HMR remounts App while retaining its imported session module.
      if (session !== defaultSession) session.dispose();
      offLevel();
      offSecondInstance();
      offSettings();
      offTask();
      window.removeEventListener("keydown", commandKey);
      window.removeEventListener("focus", focused);
      offClose();
      offHidden();
      offAboutVisibility();
      session.editor.clearCredentialDraft();
    };
  });

  function showSettings(
    sectionID: SettingsSectionID,
    preserveDraft = false,
    realmOverride?: WorkflowPane,
  ) {
    const realm = realmOverride ?? configurationRealm(sectionID, inputMode);
    if (workflowBlockedReason(realm, voiceActive, fileWorking)) return;
    navigationGeneration++;
    const origin = navigation.origin || inputMode;
    if (!preserveDraft) navigation.done();
    navigation.openSettings(sectionID, realm === "settings" ? "" : origin);
    inspectorOpen =
      realm !== "settings" && realm !== "connections" && realm !== "runtimes";
    inspectorRealm = realm;
    layout.compactPrimaryOpen = false;
    if (isWorkflowPane(realm)) {
      inputMode = realm;
      auxPane = null;
    } else auxPane = realm;
    if (
      preserveDraft &&
      session.editor.validationIssue?.section === sectionID
    ) {
      const generation = navigationGeneration;
      void tick().then(() => {
        if (generation === navigationGeneration)
          void configuration?.revealValidationIssue();
      });
    }
  }
  function openSettings(
    sectionID: SettingsSectionID = "general",
    realmOverride?: WorkflowPane,
  ) {
    navigationGeneration++;
    const realm = realmOverride ?? configurationRealm(sectionID, inputMode);
    if (workflowBlockedReason(realm, voiceActive, fileWorking)) return;
    if (
      configurationOpen &&
      configuration &&
      realm === activePane &&
      configurationSections.includes(sectionID)
    ) {
      configuration.selectSection(sectionID);
      layout.compactPrimaryOpen = false;
      return;
    }
    leaveSettings(() => showSettings(sectionID, false, realmOverride));
  }
  function openWorkflowSettings(sectionID: SettingsSectionID) {
    const realm =
      isWorkflowPane(inputMode) &&
      WORKFLOW_SECTIONS[inputMode].includes(sectionID)
        ? inputMode
        : undefined;
    openSettings(sectionID, realm);
  }
  function revealConfigurationSection(section: SettingsSectionID) {
    const realm =
      inspectorOpen &&
      isWorkflowPane(inspectorRealm) &&
      WORKFLOW_SECTIONS[inspectorRealm].includes(section)
        ? inspectorRealm
        : undefined;
    showSettings(section, true, realm);
  }
  function showConnection(request: ConnectionManagerRequest) {
    navigationGeneration++;
    navigation.connection = null;
    navigation.openConnection(request, inputMode);
    inspectorOpen = false;
    layout.compactPrimaryOpen = false;
    auxPane = "connections";
  }
  function openConnection(request: ConnectionManagerRequest) {
    // A local model is managed where it lives, not as a server.
    const local = session.editor.applied?.savedConnections.entries?.find(
      (entry) => entry.id === request.id && entry.builtIn,
    );
    if (local) {
      layout.runtimeInstanceID = local.details.managedInstanceID ?? "";
      if (configurationOpen && configuration)
        configuration.selectSection("local-runtime");
      else selectPane("runtimes");
      return;
    }
    navigationGeneration++;
    if (configurationOpen && configuration) {
      configuration.openConnection(request);
      return;
    }
    showConnection(request);
  }
  function closeInspector() {
    navigationGeneration++;
    const finish = () => {
      inspectorOpen = false;
      navigation.done();
      void tick().then(() =>
        document
          .querySelector<HTMLButtonElement>(
            'nav[aria-label="Workspace"] button[aria-current="page"]',
          )
          ?.focus(),
      );
    };
    if (inspectorOpen && configuration) configuration.requestClose(finish);
    else finish();
  }
  /** Explicit Done returns to the caller; task configuration returns to its workflow. */
  function closeSettings() {
    navigationGeneration++;
    if (inspectorOpen) {
      closeInspector();
      return;
    }
    const origin = navigation.origin;
    navigation.done();
    auxPane = null;
    if (isWorkflowPane(origin)) inputMode = origin;
  }

  function hidden() {
    if (!alive) return;
    navigationGeneration++;
    commandsOpen = false;
    layout.compactPrimaryOpen = false;
    if (configurationOpen) {
      const origin = navigation.origin;
      inspectorOpen = false;
      navigation.done();
      auxPane = null;
      if (isWorkflowPane(origin)) inputMode = origin;
    }
    session.editor.discardSettingsDraft();
    session.editor.cancelConnectionEdit();
    session.editor.clearCredentialDraft();
  }

  async function takeSettingsRequest() {
    const generation = navigationGeneration;
    try {
      const state = await WindowingService.TakeSettingsRequest();
      if (!alive || generation !== navigationGeneration || !state.pending)
        return;
      const accepted =
        configurationOpen && configuration
          ? configuration.acceptRequest(state.request)
          : navigation.acceptRequest(state.request, false);
      if (!accepted) return;
      navigationGeneration++;
      if (isWorkflowPane(state.request.origin))
        inputMode = state.request.origin;
      if (state.request.connection) {
        inspectorOpen = false;
        auxPane = "connections";
      } else showSettings(state.request.section as SettingsSectionID, true);
    } catch (cause) {
      if (alive) session.messages.fail(cause);
    }
  }

  function openAbout() {
    session.messages.clear();
    void WindowingService.OpenAbout().catch((cause) => {
      session.messages.reportFailure(String(cause));
    });
  }
</script>

<ModeWatcher defaultMode="system" disableTransitions />

<ConfigurationRecoveryDialog {session} />

<div
  class="app-shell fixed inset-0 flex flex-col overflow-hidden text-foreground"
>
  <TitleBar
    platform={session.editor.applied?.platform}
    onWindowError={(cause) => session.messages.fail(cause)}
    commandHint={macOS ? "⌘" : "Ctrl"}
    onOpenCommands={() => (commandsOpen = true)}
    primaryVisible={layout.primaryVisible && primaryAvailable}
    bottomVisible={bottomAvailable && layout.bottomVisible}
    {bottomAvailable}
    bottomUnavailableReason={auxPane === "settings"
      ? "The bottom panel is hidden in Settings"
      : layout.bottomSuppressed
        ? "The bottom panel is hidden during setup"
        : recentPanelHidden
          ? "The Recent panel is available in Voice and Audio file"
          : undefined}
    onTogglePrimary={primaryAvailable
      ? () => layout.togglePrimary()
      : undefined}
    onToggleBottom={() => layout.toggleBottom()}
  >
    {#snippet menu()}<TitleBarMenu menus={titleMenus} />{/snippet}
  </TitleBar>

  <CommandPalette bind:open={commandsOpen} {commands} />
  {#if messages.length}<Notifications shell {messages} />{/if}

  <div class="flex min-h-0 flex-1">
    <ActivityRail
      pane={activePane}
      {voiceActive}
      {fileWorking}
      onSelect={selectPane}
    />

    <WorkbenchFrame
      {layout}
      area={auxPane ?? "workflow"}
      {panelAvailable}
    >
      {#snippet panel()}
        <WorkbenchPanel
          {session}
          {inputMode}
          settingsOpen={configurationEditing}
          onOpenHistorySettings={() => openSettings("history")}
        />
      {/snippet}
      {#snippet children()}
        <div
          class="flex min-w-0 flex-1 flex-col"
          style:display={auxPane === null && !inspectorOpen ? "flex" : "none"}
        >
          <HomeScreen
            {session}
            {now}
            active={auxPane === null}
            bind:inputMode
            onOpenHistorySettings={() => openSettings("history")}
            onOpenServerSettings={() => openSettings("server")}
            onOpenProcessingSettings={() => openSettings("processing")}
            onOpenAudioSettings={() => openSettings("audio")}
            onOpenShortcutSettings={() => openSettings("shortcuts")}
            onOpenSpeechSettings={() => openSettings("speech")}
            onOpenGeneralSettings={() => openSettings("general")}
            onOpenDeliverySettings={() => openWorkflowSettings("general")}
            onOpenSettingsSection={openWorkflowSettings}
            openSection={inspectorOpen && auxPane === null
              ? navigation.active
              : null}
            onCloseSection={() => closeInspector()}
            onOpenConnection={openConnection}
            quickSettingsDisabled={configurationEditing}
          />
        </div>

        {#if inspectorOpen}
          <SettingsPane
            bind:this={configuration}
            {session}
            {navigation}
            inspector
            sections={configurationSections}
            onReturn={() => closeInspector()}
            onOpenRuntimes={() => selectPane("runtimes")}
            onNavigateExternal={showSettings}
            onConnectionNavigate={showConnection}
            onRevealSection={revealConfigurationSection}
          />
        {/if}
        {#if auxPane === "runtimes"}
          <RuntimesPane
            {session}
            workBusy={runtimeWorkBusy}
            onOpenConnections={() => openSettings("connections")}
            workflow={runtimeWorkflow}
            onOpenTask={(task) =>
              task === "cleanup"
                ? openSettings("processing")
                : selectPane(task === "speech" ? "tts" : task)}
          />
        {:else if auxPane === "history"}
          <div
            class="min-h-0 min-w-0 flex-1 flex-col"
            style:display={inspectorOpen ? "none" : "flex"}
          >
            <HistoryPane
              {session}
              onOpenHistorySettings={() => openSettings("history")}
            />
          </div>
        {:else if auxPane !== null}
          <SettingsPane
            bind:this={configuration}
            {session}
            {navigation}
            sections={configurationSections}
            workbenchPage={auxPane === "connections"}
            onNavigateExternal={showSettings}
            onConnectionNavigate={showConnection}
            onRevealSection={revealConfigurationSection}
            onReturn={closeSettings}
            onOpenRuntimes={() => {
              navigation.done();
              auxPane = "runtimes";
            }}
          />
        {/if}
        {#if (session.speech.status.source !== TTSSource.SourceCompose || !composerVisible) && session.speech.status.phase !== TTSPhase.Idle && session.speech.status.phase !== TTSPhase.Cancelled}
          <PlaybackBar
            status={session.speech.status}
            onPause={() => session.speech.pauseTTS()}
            onResume={() => session.speech.resumeTTS()}
            onRestart={() => session.speech.restartTTS()}
            onSeek={(request) => session.speech.seekTTS(request)}
            seeking={session.speech.seeking}
            saving={session.speech.saving}
            onStop={() => session.speech.stopTTS()}
            onSave={() => session.speech.saveTTSAudio()}
            onClear={() => session.speech.clearTTSAudio()}
            onOpenSettings={() => openSettings("speech")}
          />
        {/if}
      {/snippet}
    </WorkbenchFrame>
  </div>

  <StatusBar
    resources={session.resources}
    dictation={session.dictation.status}
    {now}
    toggleShortcut={(session.editor.applied ?? session.editor.draft)
      ?.toggleShortcut ?? ""}
    setupCompleted={session.editor.applied?.setupCompleted ?? true}
    unavailable={voiceUnavailable.label}
    unavailableAttention={voiceUnavailable.attention}
    connectionState={footerStatus}
    connectionDetails={footerConnection}
    disabled={session.editor.saving ||
      session.editor.quickSettingsPending.length > 0 ||
      !!session.editor.applied?.configuration.recoveryRequired}
    onCheck={() =>
      session.editor.testAppliedConnection(footerConnection.purpose)}
    onEdit={() => {
      openConnection({
        id: footerConnection.selected?.id ?? "",
        purpose: footerConnection.purpose,
        create: false,
      });
    }}
    onSettings={() =>
      openSettings(
        inputMode === "tts"
          ? "speech"
          : inputMode === "file"
            ? "server"
            : "voice-transcription",
      )}
    {aboutOpen}
    onAbout={openAbout}
  />
</div>
