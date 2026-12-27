<script lang="ts">
  import StatusBar from "$lib/components/shell/StatusBar.svelte";
  import WorkbenchFrame from "$lib/components/shell/WorkbenchFrame.svelte";
  import WorkbenchPanel from "$lib/components/shell/WorkbenchPanel.svelte";
  import PlaybackBar from "$lib/components/home/PlaybackBar.svelte";
  import Notifications from "$lib/components/shell/Notifications.svelte";
  import type { Message } from "$lib/utils/messages";
  import {
    WorkbenchLayout,
    provideWorkbenchLayout,
  } from "$lib/workbench-layout.svelte";
  import {
    taskConnectionDetails,
    taskConnectionStatus,
  } from "$lib/utils/connection";
  import { configurePickerFixture } from "./picker-data";
  import { onDestroy, onMount } from "svelte";
  import { CancellablePromise } from "@wailsio/runtime";
  import { ID as ModelProfileID } from "$bindings/modelprofile";
  import { modelOptions } from "$lib/utils/modelSettings";
  import {
    TTSPhase,
    State,
    TTSSource,
    FileTranscriptionPhase,
    HistoryProcessingStatus,
    ConnectionErrorKind,
  } from "$lib/state";
  import { Purpose } from "$bindings/savedconnection";
  import { AuthenticationMode } from "$bindings/config";
  import { Session } from "$lib/stores/session.svelte";
  import {
    settings,
    idle,
    historyEntry,
    connectionResult,
    serviceWithStatus,
  } from "$lib/stores/session-fixtures-data";
  import HomeScreen from "$lib/components/home/HomeScreen.svelte";
  import HistoryPane from "$lib/components/history/HistoryPane.svelte";
  import TitleBar from "$lib/components/shell/TitleBar.svelte";
  import ActivityRail from "$lib/components/shell/ActivityRail.svelte";
  import { type PaneID } from "$lib/panes";
  import { controlledSaves } from "./save-control";
  import { createRuntimeFixture } from "./runtime-fixture";
  import { speakerFixture } from "./speaker-fixture";

  const layout = new WorkbenchLayout();
  provideWorkbenchLayout(layout);
  let layoutRestored = $state(false);
  onMount(() => {
    layout.restore();
    // The expansion fixture exercises Recent. The app starts with it closed.
    if (historyExpansion) layout.bottomOpen = true;
    layoutRestored = true;
  });
  $effect(() => {
    if (layoutRestored) layout.save();
  });

  const listenScenario = new URLSearchParams(location.search).has(
    "listen-pending",
  );
  let listenRequests = $state(0);
  let finishListen: ((success: boolean) => void) | undefined;
  const saveScenario = new URLSearchParams(location.search).has("save-pending");
  let finishAudioSave:
    ((outcome: "saved" | "cancelled" | "failed") => void) | undefined;
  const playbackScenario = new URLSearchParams(location.search).has("playback");
  const fileStreamingScenario = new URLSearchParams(location.search).has(
    "file-streaming",
  );
  const speakerScenario = new URLSearchParams(location.search).get("speakers");
  let speakerCopy = $state("");
  const fileActionsScenario = new URLSearchParams(location.search).has(
    "file-actions",
  );
  const captureClockScenario = new URLSearchParams(location.search).has(
    "capture-clock",
  );
  let finishFileStart: ((success: boolean) => void) | undefined;
  let fileRequests = $state(0);
  let lastFileStream = $state(false);
  let seekCalls = $state(0);
  const historyExpansion =
    new URLSearchParams(location.search).get("history") === "expansion";
  const diagnosticsScenario = new URLSearchParams(location.search).get(
    "diagnostics",
  );
  const setupScenario = new URLSearchParams(location.search).get("setup");
  let openedSettings = $state("");
  let connectionChecks = 0;
  const feedbackScenario = new URLSearchParams(location.search).has("feedback");
  let speechRequests = $state(0);
  let submittedSpeechText = $state("");
  let audioSaves = $state(0);
  let current = structuredClone(settings);
  current.setupCompleted = true;
  current.historyEnabled =
    new URLSearchParams(location.search).get("history") !== "off";
  current.authenticationMode = AuthenticationMode.AuthenticationModeNone;
  current.postProcessing.model = "cleanup/standard";
  current.voiceTranscription = {
    ...current.voiceTranscription,
    baseURL: current.baseURL,
    compatibilityProfile: current.compatibilityProfile,
    authenticationMode: AuthenticationMode.AuthenticationModeNone,
    model: "speech/stt",
    modelProfile: ModelProfileID.Generic,
    realtime: false,
  };
  current.textToSpeech = {
    ...current.textToSpeech,
    enabled: true,
    baseURL: "https://speech.test/v1",
    model: "speech/tts",
    voice: "Default",
  };
  current.savedConnections.selected = {
    ...current.savedConnections.selected,
    speech: "speech-fixture",
    voice: "voice-fixture",
  };
  current.savedConnections.entries = [
    ...(current.savedConnections.entries ?? []),
    {
      id: "voice-fixture",
      builtIn: false,
      name: "Example transcription server",
      uses: [Purpose.Voice],
      hasCredential: false,
      details: {
        compatibilityProfile: current.compatibilityProfile,
        baseURL: current.baseURL,
        allowInsecureHTTP: false,
        authenticationMode: AuthenticationMode.AuthenticationModeNone,
        healthPath: "",
        headers: {},
      },
    },
    {
      id: "speech-fixture",
      builtIn: false,
      name: "Example speech server",
      uses: [Purpose.Speech],
      hasCredential: false,
      details: {
        compatibilityProfile: current.textToSpeech.compatibilityProfile,
        baseURL: current.textToSpeech.baseURL,
        allowInsecureHTTP: false,
        authenticationMode: AuthenticationMode.AuthenticationModeNone,
        healthPath: "",
        headers: {},
      },
    },
  ];
  current.modelProfiles.speech = [
    {
      id: ModelProfileID.Generic,
      name: "Generic",
      description: "Synthetic speech profile",
      reasoningOffRequired: false,
      capabilities: {
        fileDiarization: false,
        nemoTranscriptionControls: false,
        speechInstructions: false,
        speechLanguage: false,
        realtime: false,
        serverLoadedModel: false,
        vllmTranscriptionEvents: false,
        cleanupOutputLimit: false,
        cleanupDisableReasoning: false,
        fileStreaming: false,
        typedTranscriptionEvents: false,
        legacyTranscriptionSegments: false,
        languageHint: false,
        voiceDiscovery: false,
        speechSpeed: true,
        transcriptionPrompt: false,
        transcriptionHotwords: false,
        transcriptionTemperature: false,
      },
    },
  ];
  current.rememberedModels.defaults = {
    ...current.rememberedModels.defaults,
    speech: modelOptions(current, Purpose.Speech),
    voice: modelOptions(current, Purpose.Voice),
  };
  current.rememberedModels.entries = [
    ...(current.rememberedModels.entries ?? []),
    {
      connectionID: "speech-fixture",
      purpose: Purpose.Speech,
      model: "speech/alternate",
      selected: false,
      options: {
        ...modelOptions(current, Purpose.Speech),
        voice: "Alternate voice",
      },
    },
  ];
  if (new URLSearchParams(location.search).has("pickers"))
    configurePickerFixture(current);
  if (setupScenario) {
    current.setupCompleted = ![
      "first",
      "fresh",
      "retry",
      "missing-model",
      "loading",
    ].includes(setupScenario);
    current.historyEnabled = false;
    if (setupScenario === "fresh") {
      current.savedConnections.entries = [];
      current.savedConnections.selected = {};
      current.voiceTranscription.baseURL = "";
      current.voiceTranscription.model = "";
    }
    if (setupScenario === "missing-model")
      current.voiceTranscription.model = "";
  }
  if (diagnosticsScenario || speakerScenario) {
    current.baseURL = "https://files.test/v1";
    current.savedConnections.selected[Purpose.Transcription] = "file-fixture";
    current.savedConnections.entries!.push({
      id: "file-fixture",
      builtIn: false,
      name: "Example file server",
      uses: [Purpose.Transcription],
      hasCredential: false,
      details: {
        compatibilityProfile: current.compatibilityProfile,
        baseURL: current.baseURL,
        allowInsecureHTTP: false,
        authenticationMode: AuthenticationMode.AuthenticationModeNone,
        healthPath: "",
        headers: {},
      },
    });
  }
  if (diagnosticsScenario === "off") current.textToSpeech.enabled = false;
  if (diagnosticsScenario === "missing")
    current.savedConnections.selected.voice = "";
  const saves = controlledSaves((request) => {
    current = structuredClone({ ...current, ...request.settings });
    return structuredClone(current);
  });
  const session: Session = new Session(
    serviceWithStatus(() => CancellablePromise.resolve(idle), {
      dictation: {
        StartRecording: (mode) => {
          session.dictation.applyStatus({
            ...idle,
            generation: session.dictation.status.generation + 1,
            state: State.Recording,
            recordingMode: mode,
            startedAt: new Date().toISOString(),
            canCancel: true,
          });
          return CancellablePromise.resolve();
        },
        ClearCurrent: () => {
          session.dictation.applyStatus({
            ...idle,
            generation: session.dictation.status.generation,
            transcript: "",
          });
          return CancellablePromise.resolve();
        },
        StopRecording: () => {
          session.dictation.applyStatus({
            ...session.dictation.status,
            state: State.Transcribing,
          });
          return CancellablePromise.resolve();
        },
        Cancel: () => {
          session.dictation.applyStatus({
            ...idle,
            generation: session.dictation.status.generation,
          });
          return CancellablePromise.resolve();
        },
      },
      connection: {
        TestSavedConnection: () => {
          connectionChecks++;
          return CancellablePromise.resolve({
            ...structuredClone(connectionResult),
            ...(connectionChecks === 1 &&
            (["retry", "connection"].includes(setupScenario ?? "") ||
              diagnosticsScenario === "failure")
              ? {
                  reachable: false,
                  errorKind: ConnectionErrorKind.ConnectionErrorNetwork,
                  httpStatus: 0,
                }
              : {}),
          });
        },
      },
      files: {
        TryFileStreamingAgain: () => {
          session.files.applyStatus({
            ...session.files.status,
            streamingUnavailable: false,
          });
          return CancellablePromise.resolve();
        },
        StartFileTranscription: (stream) => {
          fileRequests++;
          lastFileStream = stream;
          if (fileActionsScenario) {
            return new CancellablePromise<void>((resolve, reject) => {
              finishFileStart = (success) => {
                finishFileStart = undefined;
                if (!success) {
                  reject(
                    new Error("The file could not be started. Try again."),
                  );
                  return;
                }
                session.files.applyStatus({
                  ...session.files.status,
                  phase: FileTranscriptionPhase.FileTranscriptionUploading,
                  canStart: false,
                  canCancel: true,
                });
                resolve();
              };
            });
          }
          session.files.applyStatus({
            ...session.files.status,
            phase: FileTranscriptionPhase.FileTranscriptionUploading,
            canStart: false,
            canCancel: true,
          });
          return CancellablePromise.resolve();
        },
        ...(speakerScenario &&
          speakerFixture(
            () => session,
            (text) => (speakerCopy = text),
            speakerScenario,
          )),
      },
      speech: {
        Seek: (request) => {
          seekCalls++;
          const status = session.speech.status;
          if (request.generation !== status.generation)
            return CancellablePromise.reject(new Error("stale seek"));
          const atEnd =
            request.positionMilliseconds === status.durationMilliseconds;
          const playing = status.phase === TTSPhase.Playing && !atEnd;
          const next = {
            ...status,
            positionMilliseconds: request.positionMilliseconds,
            phase: atEnd
              ? TTSPhase.Completed
              : playing
                ? TTSPhase.Playing
                : TTSPhase.Paused,
            canPause: playing,
            canResume: !playing && !atEnd,
            canStop: !atEnd,
          };
          session.speech.applyStatus(next);
          return CancellablePromise.resolve(next);
        },
        Pause: () => {
          session.speech.applyStatus({
            ...session.speech.status,
            phase: TTSPhase.Paused,
            canPause: false,
            canResume: true,
          });
          return CancellablePromise.resolve();
        },
        Resume: () => {
          session.speech.applyStatus({
            ...session.speech.status,
            phase: TTSPhase.Playing,
            canPause: true,
            canResume: false,
          });
          return CancellablePromise.resolve();
        },
        SpeakText: (text) => {
          speechRequests++;
          submittedSpeechText = text;
          if (playbackScenario) {
            session.speech.applyStatus({
              ...session.speech.status,
              generation: session.speech.status.generation + 1,
              source: TTSSource.SourceCompose,
              phase: TTSPhase.Generating,
              durationMilliseconds: 0,
              positionMilliseconds: 0,
              canSeek: false,
              canPause: false,
              canResume: false,
              canRestart: false,
              canSave: false,
              canStop: true,
              canClear: false,
            });
            return CancellablePromise.resolve();
          }
          session.speech.applyStatus({
            ...session.speech.status,
            generation: speechRequests,
            source: TTSSource.SourceCompose,
            phase:
              speechRequests === 1 && feedbackScenario
                ? TTSPhase.Failed
                : TTSPhase.Completed,
            message:
              speechRequests === 1 && feedbackScenario
                ? "The speech service could not complete this request. Check the connection and selected voice, then try again. ".repeat(
                    5,
                  )
                : "",
            canClear: true,
            canSave: speechRequests > 1,
            canRestart: speechRequests > 1,
          });
          return CancellablePromise.resolve();
        },
        SaveAudio: () => {
          audioSaves++;
          if (saveScenario) {
            const pending = CancellablePromise.withResolvers<boolean>();
            finishAudioSave = (outcome) => {
              finishAudioSave = undefined;
              if (outcome === "failed")
                pending.reject(new Error("Audio could not be saved"));
              else pending.resolve(outcome === "saved");
            };
            return pending.promise;
          }
          return feedbackScenario && audioSaves === 1
            ? CancellablePromise.reject(
                new Error(
                  "The audio file could not be saved. Choose another folder and try again. ".repeat(
                    8,
                  ),
                ),
              )
            : CancellablePromise.resolve(true);
        },
        ClearAudio: () => {
          session.speech.applyStatus({
            ...session.speech.status,
            phase: TTSPhase.Idle,
            canClear: false,
            canSave: false,
            canRestart: false,
          });
          return CancellablePromise.resolve();
        },
        PlayHistoryEntry: (id) =>
          listenScenario
            ? startListen(TTSSource.SourceHistory, id)
            : CancellablePromise.resolve(),
        PlayFileTranscript: () =>
          listenScenario
            ? startListen(TTSSource.SourceFile)
            : CancellablePromise.resolve(),
        PlayVoiceTranscript: (generation) => {
          if (listenScenario) return startListen(TTSSource.SourceVoice);
          if (generation !== 7)
            return CancellablePromise.reject(
              new Error("Wrong result generation"),
            );
          session.speech.applyStatus({
            ...session.speech.status,
            generation: 1,
            source: TTSSource.SourceVoice,
            phase: TTSPhase.Completed,
            canRestart: true,
            canClear: true,
          });
          return CancellablePromise.resolve();
        },
      },
      settings: {
        SaveSettings: (request) =>
          saves.save(structuredClone($state.snapshot(request))),
      },
    }),
  );
  // Explicit metadata-only scenario for reviewing local-first setup. This is
  // synthetic platform support, never a claim about the browser host.
  if (new URLSearchParams(location.search).has("local-options")) {
    session.runtime.providers = createRuntimeFixture(
      true,
      () => {},
      false,
    ).providers;
  }
  // Existing synthetic runtime catalog, selected explicitly for branding review.
  if (new URLSearchParams(location.search).has("local-model")) {
    const local = createRuntimeFixture(true, () => {}, true);
    const row = local.control.snapshot()[0];
    const model = local.providers[0].models?.[0];
    session.runtime.providers = local.providers;
    session.runtime.instances = local.control.snapshot();
    current.managedRuntimes = [row.instance];
    current.voiceTranscription.managedInstanceID = row.instance.id;
    current.voiceTranscription.baseURL = "http://127.0.0.1:8178/v1";
    current.voiceTranscription.model = row.instance.model;
    if (model?.contracts?.[0]) {
      current.voiceTranscription.compatibilityProfile =
        model.contracts[0].compatibilityProfile;
      current.voiceTranscription.modelProfile = model.contracts[0].modelProfile;
    }
    const saved = current.savedConnections.entries?.find(
      (entry) => entry.id === "voice-fixture",
    );
    if (saved) {
      saved.builtIn = true;
      saved.name = "NeMo-Speech.cpp";
      saved.details = {
        ...saved.details,
        managedInstanceID: row.instance.id,
        baseURL: current.voiceTranscription.baseURL,
        compatibilityProfile: current.voiceTranscription.compatibilityProfile,
      };
    }
  }
  session.editor.applySettingsSnapshot(structuredClone(current));
  session.editor.devices = [
    { id: "desk-mic", name: "Desk microphone", default: true },
  ];
  session.editor.connection = structuredClone(connectionResult);
  session.dictation.status = {
    ...idle,
    generation: 7,
    transcript: "Testing, testing.",
  };
  session.history.entries = (current.historyEnabled ? [1, 2] : []).map(
    (id) => ({
      ...structuredClone(historyEntry),
      id,
      text: "Testing, testing.",
      rawText: "Testing, testing.",
    }),
  );
  if (new URLSearchParams(location.search).get("history") === "review") {
    session.history.entries[0] = {
      ...session.history.entries[0],
      processingStatus: HistoryProcessingStatus.HistoryProcessingCompleted,
      text: "Testing, testing.",
      rawText: "um testing testing",
      processedText: "Testing, testing.",
    };
    session.history.entries[1] = {
      ...session.history.entries[1],
      processingStatus: HistoryProcessingStatus.HistoryProcessingFailed,
      processingMessage:
        "Cleanup could not finish because the server was unavailable. The raw transcript was kept and is ready to copy.",
    };
  }
  const sampleTranscript =
    "The first paragraph stays readable in full without opening the latest transcript.\n\nThe second paragraph preserves the original spacing and continues beyond a compact history preview.\n\nThe final paragraph is visible too, while older results take less space.";
  let nextHistoryID = 3;
  if (historyExpansion) {
    session.history.entries = [2, 1].map((id) => ({
      ...structuredClone(historyEntry),
      id,
      text: sampleTranscript,
      rawText: sampleTranscript,
      characterCount: sampleTranscript.length,
    }));
  }
  function addHistoryTranscript() {
    session.history.entries = [
      {
        ...structuredClone(historyEntry),
        id: nextHistoryID++,
        text: sampleTranscript,
        rawText: sampleTranscript,
        characterCount: sampleTranscript.length,
      },
      ...session.history.entries,
    ];
  }
  function updateHistoryTranscript() {
    session.history.entries = session.history.entries.map((entry, index) =>
      index
        ? entry
        : {
            ...entry,
            processingStatus:
              HistoryProcessingStatus.HistoryProcessingCompleted,
            processedText: "Cleaned. " + sampleTranscript,
            text: "Cleaned. " + sampleTranscript,
          },
    );
  }
  function showFileTranscript() {
    session.files.applyStatus({
      ...session.files.status,
      generation: 99,
      phase: FileTranscriptionPhase.FileTranscriptionFailed,
      transcript: sampleTranscript,
      fileName: "Example recording.wav",
      canCopy: true,
    });
    inputMode = "file";
  }
  if (new URLSearchParams(location.search).has("file-error")) {
    session.files.applyStatus({
      ...session.files.status,
      generation: 8,
      phase: FileTranscriptionPhase.FileTranscriptionFailed,
      fileName: "Example recording.wav",
      fileSize: 10240,
      canStart: true,
      message:
        "The transcription server did not respond before the request timeout. Check the connection or increase the request timeout in Audio-file transcription settings, then retry this file.",
    });
  }
  if (setupScenario) {
    session.dictation.status = { ...idle, transcript: "" };
    session.editor.connection = null;
    if (setupScenario === "microphone" || setupScenario === "loading")
      session.editor.devices = [];
    if (setupScenario === "loading") session.editor.devicesBusy = true;
    if (setupScenario === "connection")
      void session.editor.testVoiceConnection();
  } else if (!diagnosticsScenario && current.savedConnections.selected.voice) {
    // This standalone fixture replaces App, which owns the initial Voice probe.
    // Setup and diagnostics scenarios control when their first fake check runs.
    void session.editor.testVoiceConnection();
  }
  if (new URLSearchParams(location.search).get("feedback") === "voice") {
    session.dictation.status = {
      ...idle,
      generation: 8,
      state: State.Failed,
      canCopy: false,
      message:
        "The transcription request timed out. Review the connection before recording again. ".repeat(
          6,
        ),
    };
  }
  const copyOutcome = new URLSearchParams(location.search).get("copy-outcome");
  if (copyOutcome) {
    const messages: Record<string, string> = {
      capture:
        "Automatic insertion unavailable (capture: value_not_settable). Copy the transcript and paste it where you want it.",
      dispatch:
        "Automatic insertion could not be confirmed (send: dispatch_failed). Check the target for any text already inserted before pasting.",
      manual: "Transcript ready to copy",
      unknown: "Transcript ready—copy required",
    };
    session.dictation.status = {
      ...idle,
      generation: 9,
      state: State.Failed,
      canCopy: true,
      transcript: "Synthetic insertion diagnostic fixture.",
      message: messages[copyOutcome] || messages.unknown,
    };
  }
  if (diagnosticsScenario) {
    session.editor.connection = null;
    if (diagnosticsScenario === "stale") {
      session.editor.draft!.textToSpeech.baseURL =
        "https://unsaved-draft.test/v1";
      void session.editor.testTextToSpeechConnection();
    }
  }
  function startListen(source: TTSSource, historyID?: number) {
    listenRequests++;
    const pending = CancellablePromise.withResolvers<void>();
    finishListen = (success) => {
      finishListen = undefined;
      if (!success) {
        pending.reject(new Error("Speech is unavailable"));
        return;
      }
      session.speech.applyStatus({
        ...session.speech.status,
        generation: session.speech.status.generation + 1,
        source,
        historyID,
        phase: TTSPhase.Generating,
        canStop: true,
      });
      pending.resolve();
    };
    return pending.promise;
  }
  function finishGeneration() {
    session.speech.applyStatus({
      ...session.speech.status,
      phase: TTSPhase.Playing,
      durationMilliseconds: 60000,
      positionMilliseconds: 10000,
      canSeek: true,
      canPause: true,
      canResume: false,
      canRestart: true,
      canSave: true,
      canClear: true,
      canStop: true,
    });
  }
  function fileCapability(unavailable: boolean, profile = false) {
    session.files.applyStatus({
      ...session.files.status,
      generation: session.files.status.generation + 1,
      phase: FileTranscriptionPhase.FileTranscriptionSelected,
      fileName: "Example recording.wav",
      fileSize: 10240,
      canStart: true,
      canCancel: false,
      streamingUnavailable: unavailable,
      streamingProfileUnavailable: profile,
    });
  }
  window.testSaves = saves.control;
  onDestroy(() => session.dispose());
  let inputMode = $state("voice");
  let activePane = $state<PaneID>("voice");
  const messages = $derived.by(() => {
    const items: Message[] = [];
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
      (session.speech.status.source !== TTSSource.SourceCompose ||
        (activePane !== "history" && inputMode === "tts")) &&
      session.messages.isSpeechFailure(session.speech.status.generation);
    if (session.messages.error && !speechFailureVisible)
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
  const noop = () => {};
  const footerStatus = $derived(
    taskConnectionStatus(inputMode, session.editor, Date.now()),
  );
  const footerConnection = $derived(
    taskConnectionDetails(inputMode, session.editor),
  );
  let now = $state(Date.now());
  $effect(() => {
    const timer = setInterval(() => (now = Date.now()), 1_000);
    return () => clearInterval(timer);
  });
</script>

<div
  class="flex h-screen flex-col overflow-hidden bg-background text-foreground"
>
  <TitleBar
    onOpenCommands={noop}
    primaryVisible={layout.primaryVisible}
    bottomVisible={layout.bottomVisible}
    bottomAvailable={layout.bottomAvailable.current && !layout.bottomSuppressed}
    bottomUnavailableReason={layout.bottomSuppressed
      ? "The bottom panel is hidden during setup"
      : undefined}
    onTogglePrimary={() => layout.togglePrimary()}
    onToggleBottom={() => layout.toggleBottom()}
  />
  {#if messages.length}<Notifications shell {messages} />{/if}
  <div class="flex min-h-0 flex-1">
    <ActivityRail
      pane={activePane}
      voiceActive={session.dictation.status.state !== State.Idle &&
        session.dictation.status.state !== State.Failed}
      fileWorking={session.files.starting || session.files.status.canCancel}
      onSelect={(id) => {
        if (id === "history") activePane = id;
        else if (id === "voice" || id === "file" || id === "tts") {
          activePane = id;
          inputMode = id;
        }
      }}
    />
    <WorkbenchFrame
      {layout}
      area={activePane === "history" ? "history" : "workflow"}
    >
      {#snippet panel()}
        <WorkbenchPanel
          {session}
          {inputMode}
          settingsOpen={false}
          onOpenHistorySettings={() => (openedSettings = "History settings")}
        />
      {/snippet}
      {#if activePane === "history"}
        <HistoryPane
          {session}
          onOpenHistorySettings={() => (openedSettings = "History settings")}
        />
      {:else}
        <HomeScreen
          {session}
          {now}
          bind:inputMode
          onOpenHistorySettings={noop}
          onOpenServerSettings={() =>
            (openedSettings = "File transcription settings")}
          onOpenProcessingSettings={noop}
          onOpenAudioSettings={() => (openedSettings = "Audio settings")}
          onOpenShortcutSettings={() => (openedSettings = "Shortcut settings")}
          onOpenSpeechSettings={() => (openedSettings = "Speech settings")}
          onOpenGeneralSettings={noop}
          onOpenSettingsSection={(section) =>
            (openedSettings = `${section} settings`)}
          onOpenConnection={(request) =>
            (openedSettings = `Edit ${request.id || "connections"} for ${request.purpose}`)}
        />
      {/if}
      {#if (session.speech.status.source !== TTSSource.SourceCompose || activePane === "history" || inputMode !== "tts") && session.speech.status.phase !== TTSPhase.Idle && session.speech.status.phase !== TTSPhase.Cancelled}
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
          onOpenSettings={() => (openedSettings = "Speech settings")}
        />
      {/if}
    </WorkbenchFrame>
  </div>
  <StatusBar
    dictation={session.dictation.status}
    {now}
    connectionState={footerStatus}
    connectionDetails={footerConnection}
    onCheck={() =>
      session.editor.testAppliedConnection(footerConnection.purpose)}
    onEdit={() =>
      (openedSettings = `Edit ${footerConnection.selected?.id || "connections"} for ${footerConnection.purpose}`)}
    onSettings={() => (openedSettings = "Speech settings")}
    onAbout={noop}
    toggleShortcut={session.editor.applied?.toggleShortcut ?? ""}
  />
  {#if openedSettings}<p class="sr-only" role="status">
      {openedSettings}
    </p>{/if}
  {#if !diagnosticsScenario}
    <footer
      class="flex h-9 shrink-0 items-center border-t border-hairline bg-layer-fill px-4 text-xs text-muted-foreground"
    >
      {#if listenScenario}
        <div class="flex gap-3">
          <button onclick={() => finishListen?.(true)}>Accept listen</button>
          <button onclick={() => finishListen?.(false)}>Reject listen</button>
          <button onclick={finishGeneration}>Finish generation</button>
          <button onclick={showFileTranscript}>Show file result</button>
          <span>Listen requests: {listenRequests}</span>
        </div>
      {:else if captureClockScenario}
        <div class="flex gap-3">
          <button
            onclick={() =>
              session.dictation.applyStatus({
                ...idle,
                generation: session.dictation.status.generation + 1,
                state: State.Recording,
                startedAt: new Date(Date.now() - 4000).toISOString(),
                canCancel: true,
              })}>Simulate recording</button
          >
          <button
            onclick={() =>
              session.dictation.applyStatus({
                ...session.dictation.status,
                state: State.Transcribing,
                startedAt: "0001-01-01T00:00:00Z",
              })}>Simulate transcription</button
          >
        </div>
      {:else if speakerScenario}
        <output aria-label="Fixture clipboard" class="sr-only"
          >{speakerCopy}</output
        >
      {:else if fileStreamingScenario}
        <div class="flex flex-wrap gap-3">
          <button onclick={() => fileCapability(false)}
            >Streaming supported</button
          >
          <button onclick={() => fileCapability(true)}
            >Streaming rejected</button
          >
          <button onclick={() => fileCapability(true, true)}
            >Completed-only profile</button
          >
          {#if fileActionsScenario}
            <button onclick={() => finishFileStart?.(true)}
              >Admit file start</button
            >
            <button onclick={() => finishFileStart?.(false)}
              >Reject file start</button
            >
          {/if}
          <span role="status"
            >File requests: {fileRequests}; streaming: {String(
              lastFileStream,
            )}</span
          >
        </div>
      {:else if playbackScenario}
        <div class="flex flex-wrap gap-3">
          <button onclick={finishGeneration}>Finish generation</button>
          <button
            onclick={() =>
              session.speech.applyStatus({
                ...session.speech.status,
                source: TTSSource.SourceVoice,
              })}>Show transcript playback</button
          >
          <button
            onclick={() =>
              session.speech.applyStatus({
                ...session.speech.status,
                positionMilliseconds:
                  session.speech.status.positionMilliseconds + 137,
              })}>Advance playback</button
          >
          <button
            onclick={() =>
              session.speech.applyStatus({
                ...session.speech.status,
                generation: session.speech.status.generation + 1,
                positionMilliseconds: 5000,
              })}>Replace audio</button
          >
          <span role="status"
            >Speech requests: {speechRequests}; seek requests: {seekCalls}</span
          >
          <span class="sr-only" aria-label="Submitted speech text"
            >{submittedSpeechText}</span
          >
          {#if saveScenario}
            <button onclick={() => finishAudioSave?.("saved")}
              >Complete save</button
            >
            <button onclick={() => finishAudioSave?.("cancelled")}
              >Cancel save</button
            >
            <button onclick={() => finishAudioSave?.("failed")}
              >Fail save</button
            >
            <span>Save requests: {audioSaves}</span>
          {/if}
        </div>
      {:else if historyExpansion}
        <div class="flex gap-3">
          <button onclick={addHistoryTranscript}>Add transcript</button>
          <button onclick={updateHistoryTranscript}>Update latest</button>
          <button onclick={showFileTranscript}>Show file result</button>
          <button onclick={() => void session.history.clearHistory()}
            >Clear history</button
          >
        </div>
      {:else}
        {openedSettings || "Transcription: Reachable · Example connection"}
      {/if}
    </footer>
  {/if}
</div>
