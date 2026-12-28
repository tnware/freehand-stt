<script lang="ts">
  import { setContext, untrack } from "svelte";
  import MicIcon from "@lucide/svelte/icons/mic";
  import FileAudioIcon from "@lucide/svelte/icons/file-audio";
  import Volume2Icon from "@lucide/svelte/icons/volume-2";
  import PaneHeader from "./PaneHeader.svelte";
  import { getWorkbenchLayout } from "$lib/workbench-layout.svelte";
  import SidebarContribution from "$lib/components/shell/SidebarContribution.svelte";
  import { SETTINGS_NAVIGATION, type SettingsSectionID } from "$lib/navigation";
  import {
    SERVER_NAVIGATION,
    type ConnectionManagerRequest,
  } from "$lib/shell-navigation.svelte";
  import { Purpose } from "$bindings/savedconnection";
  import CurrentResult from "$lib/components/home/CurrentResult.svelte";
  import VoiceBar from "./VoiceBar.svelte";
  import WorkflowSettingsButton from "./WorkflowSettingsButton.svelte";
  import VoiceTranscriptionSettings from "./VoiceTranscriptionSettings.svelte";
  import FileSetupControls from "./FileSetupControls.svelte";
  import LocalSetup from "$lib/components/runtimes/LocalSetup.svelte";
  import ServerSetupCard from "$lib/components/settings/ServerSetupCard.svelte";
  import { localSetupOptions } from "$lib/utils/localSetupPlan";
  import ReadinessPanel from "$lib/components/home/ReadinessPanel.svelte";
  import FileBar from "./FileBar.svelte";
  import TurnOnHistory from "$lib/components/history/TurnOnHistory.svelte";
  import WorkflowSidebar from "./WorkflowSidebar.svelte";
  import TextToSpeech from "$lib/components/home/TextToSpeech.svelte";
  import { Skeleton } from "$lib/components/ui/skeleton";
  import type { Session } from "$lib/stores/session.svelte";
  import { isFailure, outcomeNote, statusMessage } from "$lib/utils/status";
  import { reusableConnection } from "$lib/utils/connectionSetup";
  import { runtimeWorkflowTargets } from "$lib/utils/runtimeWorkflowUse";
  import { appReadiness, readinessVisible } from "$lib/utils/readiness";
  import { FileTranscriptionPhase, TTSPhase, TTSSource } from "$lib/state";

  let {
    session,
    now,
    active = true,
    openSection = null,
    onCloseSection,
    inputMode = $bindable("voice"),
    onOpenHistorySettings,
    onOpenServerSettings,
    onOpenAudioSettings,
    onOpenShortcutSettings,
    onOpenSpeechSettings,
    onOpenSettingsSection,
    onOpenConnection,
    quickSettingsDisabled = false,
  }: {
    session: Session;
    /** Shared shell clock; the input stage renders a per-second capture time. */
    now: number;
    /** The retained workspace releases sensitive readers while another pane is shown. */
    active?: boolean;
    /** The settings page currently open in this workflow, if any. */
    openSection?: SettingsSectionID | null;
    onCloseSection?: () => void;
    inputMode: string;
    onOpenHistorySettings: () => void;
    onOpenServerSettings: () => void;
    onOpenAudioSettings: () => void;
    onOpenShortcutSettings: () => void;
    onOpenSpeechSettings: () => void;
    /** Navigates the shell to a settings section; there is no second window. */
    onOpenSettingsSection: (section: SettingsSectionID) => void;
    onOpenConnection: (request: ConnectionManagerRequest) => void;
    quickSettingsDisabled?: boolean;
  } = $props();
  const workbench = getWorkbenchLayout();

  setContext(SETTINGS_NAVIGATION, (section: SettingsSectionID) =>
    onOpenSettingsSection(section),
  );
  setContext(
    SERVER_NAVIGATION,
    (request: ConnectionManagerRequest) => {
      if (!quickSettingsDisabled) onOpenConnection(request);
    },
  );

  const fileWorking = $derived(session.fileWorking);
  const voiceActive = $derived(session.voiceActive);
  const ttsWorking = $derived(
    session.speech.status.phase === TTSPhase.Generating ||
      session.speech.status.phase === TTSPhase.Playing ||
      session.speech.status.phase === TTSPhase.Paused,
  );
  const runtimeSettings = $derived(
    session.editor.applied ?? session.editor.draft,
  );
  const instanceID = $derived(
    (inputMode === "file"
      ? runtimeSettings?.managedInstanceID
      : inputMode === "tts"
        ? runtimeSettings?.textToSpeech.managedInstanceID
        : runtimeSettings?.voiceTranscription.managedInstanceID) ?? "",
  );
  const managed = $derived(!!instanceID);
  const runtime = $derived(session.runtime.statusFor(instanceID));
  let connectingServer = $state(false);
  const engineState = $derived(
    managed ? session.localAvailability(instanceID, now) : null,
  );
  function startRuntime() {
    if (instanceID) void session.runtime.run(instanceID, "Start");
  }
  const localAvailability = $derived(
    localSetupOptions(session.runtime.providers, "voice").length
      ? ("available" as const)
      : session.runtime.loading && !session.runtime.providers.length
        ? ("checking" as const)
        : ("unavailable" as const),
  );
  function openLocalRuntime() {
    onOpenSettingsSection("local-runtime");
  }
  const readiness = $derived(
    runtimeSettings
      ? appReadiness(
          runtimeSettings,
          inputMode === "file"
            ? session.editor.connection
            : session.editor.currentVoiceConnection,
          session.editor.devices,
          session.editor.devicesBusy,
          inputMode === "file" ? "file" : "voice",
          runtime,
        )
      : null,
  );
  const reusePurpose = $derived(
    inputMode === "file" ? Purpose.Transcription : Purpose.Voice,
  );
  const reuse = $derived.by(() => {
    const offer =
      runtimeSettings && reusableConnection(runtimeSettings, reusePurpose);
    return offer
      ? {
          name: offer.connection.name,
          model: offer.model,
          from: runtimeWorkflowTargets[
            offer.from === Purpose.Voice ? "voice" : "file"
          ].label,
        }
      : null;
  });
  // Setup is over once every check passes; a page with only "Finish" on it
  // would be one more click with nothing to decide. The button stays as the
  // way forward if this save fails. Another page may have done the setup, so
  // this does not wait for Voice to be on screen.
  let setupFinishTried = false;
  $effect(() => {
    if (
      openSection ||
      inputMode !== "voice" ||
      !readiness?.canComplete ||
      setupFinishTried ||
      session.localSetup.running ||
      session.editor.dirty ||
      session.editor.saving ||
      session.editor.connectionDraft !== null
    )
      return;
    setupFinishTried = true;
    untrack(() => void session.editor.completeSetup());
  });
  let dismissedRecoveryKey = $state("");
  function addConnection(purpose: Purpose) {
    if (quickSettingsDisabled) return;
    onOpenConnection({ id: "", purpose, create: true });
  }
  const showReadiness = $derived(
    Boolean(
      inputMode !== "tts" &&
      readiness &&
      readinessVisible(readiness, dismissedRecoveryKey) &&
      // Lifecycle and metadata availability belong in the capture strip. Keep
      // the transcript mounted while these recoverable checks change state.
      !(
        !readiness.initialSetup &&
        readiness.steps.every(
          (step) =>
            !step.blocking ||
            (managed && step.settingsSection === "local-runtime") ||
            (inputMode === "voice" && !managed && step.id === "connection"),
        )
      ) &&
      !voiceActive &&
      !fileWorking,
    ),
  );
  const voiceLive = $derived(
    session.dictation.status.live &&
      (session.dictation.status.state === "recording" ||
        session.dictation.status.state === "transcribing"),
  );
  // With nothing to read yet, capture is the page. It docks above the
  // transcript as soon as there is text or a message to show.
  const stage = $derived(
    !showReadiness &&
      (inputMode === "voice"
        ? !session.dictation.status.transcript &&
          !session.dictation.previous &&
          !voiceLive &&
          (isFailure(session.dictation.status) ||
            !statusMessage(session.dictation.status))
        : inputMode === "file"
          ? !session.files.status.transcript &&
            !session.files.previous &&
            session.files.status.phase !==
              FileTranscriptionPhase.FileTranscriptionCompleted
          : false),
  );
  const initialSetupVisible = $derived(
    showReadiness &&
      Boolean(readiness?.initialSetup || !readiness?.connectionSelected),
  );
  $effect(() => {
    if (active && initialSetupVisible && workbench.tab === "recent")
      return workbench.suppressBottomPanel();
  });
  const paneTitle = $derived(
    inputMode === "file"
      ? "Audio file"
      : inputMode === "tts"
        ? "Text to speech"
        : "Voice transcription",
  );

  const microphoneLabel = $derived.by(() => {
    const selectedID = runtimeSettings?.microphoneID ?? "";
    if (!selectedID) return "System default";
    return (
      session.editor.devices.find((device) => device.id === selectedID)?.name ??
      "Selected microphone"
    );
  });

  // Keep the active job visible. A hotkey can start voice capture while the
  // file tab is selected, so the UI must follow the work rather than hide it.
  // Speech needs no such pull: its playback bar follows the user to every page.
  $effect(() => {
    if (voiceActive) inputMode = "voice";
    else if (fileWorking) inputMode = "file";
  });

</script>

<main
  class={["home", { onboarding: showReadiness }]}
  aria-label="Freehand workspace"
>
  <div class="workspace">
    {#if session.editor.draft && (inputMode === "tts" || openSection || !readiness?.initialSetup)}
      <SidebarContribution id="workflow">
        <div class="workflow-sidebar-shell">
          <WorkflowSidebar
            {session}
            workflow={inputMode === "file"
              ? "file"
              : inputMode === "tts"
                ? "tts"
                : "voice"}
            title={paneTitle}
            disabled={session.editor.saving}
            editing={quickSettingsDisabled}
            {openSection}
            onShowWork={() => onCloseSection?.()}
            onOpenSection={onOpenSettingsSection}
          />
        </div>
      </SidebarContribution>
    {/if}
    <div class="body">
      <PaneHeader
        title={paneTitle}
        icon={inputMode === "file"
          ? FileAudioIcon
          : inputMode === "tts"
            ? Volume2Icon
            : MicIcon}
      >
        {#snippet actions()}
          {#if !workbench.primaryVisible}<WorkflowSettingsButton
              label={inputMode === "file"
                ? "Audio file settings"
                : inputMode === "tts"
                  ? "Text to speech settings"
                  : "Voice settings"}
              disabled={!session.editor.draft || session.editor.saving}
              onclick={() =>
                inputMode === "file"
                  ? onOpenServerSettings()
                  : inputMode === "tts"
                    ? onOpenSpeechSettings()
                    : onOpenSettingsSection("voice-transcription")}
            />{/if}
        {/snippet}
      </PaneHeader>
      {#if inputMode === "voice" && session.editor.draft && !readiness?.initialSetup}
        <div class={["transport-frame", { stage }]}>
          <VoiceBar
            {stage}
            showSettings={false}
            status={session.dictation.status}
            {now}
            busy={fileWorking}
            availability={session.voiceAvailability(now)}
            onStartRuntime={startRuntime}
            onCheckConnection={() =>
              session.editor.testAppliedConnection(Purpose.Voice)}
            connectionCheckDisabled={session.editor.saving ||
              !!session.editor.quickSettingsPending.length ||
              !!runtimeSettings?.configuration.recoveryRequired}
            microphone={microphoneLabel}
            toggleShortcut={runtimeSettings?.toggleShortcut ?? ""}
            onToggle={() => session.dictation.toggleRecording()}
            onCancel={() => session.dictation.cancel()}
            onOpenOptions={() => onOpenSettingsSection("voice-transcription")}
            optionsDisabled={session.editor.saving}
            onOpenMicrophone={onOpenAudioSettings}
            onOpenSettings={() =>
              managed
                ? openLocalRuntime()
                : onOpenSettingsSection("voice-transcription")}
          />
        </div>
      {/if}
      {#if inputMode === "file" && session.editor.draft && !readiness?.initialSetup && !(showReadiness && !readiness?.connectionSelected && session.files.status.phase === FileTranscriptionPhase.FileTranscriptionEmpty)}
        <div class={["transport-frame", { stage }]}>
          <FileBar
            {stage}
            showSettings={false}
            status={session.files.status}
            startedAt={session.files.startedAt}
            choosing={session.files.choosing}
            starting={session.files.starting}
            cancelling={session.files.cancelling}
            clearing={session.files.clearing}
            bind:labelSpeakers={session.files.labelSpeakers}
            blocked={voiceActive || ttsWorking
              ? "Finish the current job first"
              : engineState?.blocked
                ? engineState.label
                : ""}
            onStartRuntime={engineState?.action === "start"
              ? startRuntime
              : undefined}
            resettingStreaming={session.files.resettingStreaming}
            onChoose={() => session.files.chooseAudioFile()}
            onStart={() => session.files.startFileTranscription()}
            onCancel={() => session.files.cancelFileTranscription()}
            onClear={() => session.files.clearAudioFile()}
            onTryStreamingAgain={() => session.files.tryFileStreamingAgain()}
            optionsDisabled={session.editor.saving}
            onOpenSettings={onOpenServerSettings}
          />
        </div>
      {/if}
      {#if inputMode === "tts" && session.editor.draft}
        <TextToSpeech
          showSettings={false}
          bind:text={session.speech.draft}
          settings={runtimeSettings?.textToSpeech ??
            session.editor.draft.textToSpeech}
          status={session.speech.status}
          unavailable={voiceActive || fileWorking}
          submitting={session.speech.submitting ||
            session.speech.listening !== null}
          onSpeak={(text) => session.speech.speakText(text)}
          onPause={() => session.speech.pauseTTS()}
          onResume={() => session.speech.resumeTTS()}
          onRestart={() => session.speech.restartTTS()}
          onSeek={(request) => session.speech.seekTTS(request)}
          seeking={session.speech.seeking}
          saving={session.speech.saving}
          onStop={() => session.speech.stopTTS()}
          onSave={() => session.speech.saveTTSAudio()}
          onClear={() => session.speech.clearTTSAudio()}
          onOpenSettings={onOpenSpeechSettings}
          onTurnOn={() =>
            void session.editor.updateQuickSettings(
              { textToSpeech: { enabled: true } },
              "speech-controls",
            )}
          turningOn={session.editor.isQuickSettingsPending("speech-controls")}
          optionsDisabled={session.editor.saving || session.editor.dirty}
        ></TextToSpeech>
      {:else}
        <div class={["flex min-h-0 flex-col", stage ? "shrink-0" : "flex-1"]}>
            <div class="task-main">
              {#if session.editor.draft && inputMode !== "tts" && !stage && (!showReadiness || (inputMode === "file" ? session.files.status.transcript : session.dictation.status.transcript))}
                <CurrentResult
                  speakers={inputMode === "file"
                    ? session.files.speakers
                    : undefined}
                  live={inputMode === "voice" &&
                    session.dictation.status.live &&
                    (session.dictation.status.state === "recording" ||
                      session.dictation.status.state === "transcribing")}
                  finishing={session.dictation.status.state ===
                    "transcribing"}
                  liveFinal={session.dictation.status.liveFinal ?? ""}
                  livePartial={session.dictation.status.livePartial ?? ""}
                  liveNote={session.dictation.status.liveTyping
                    ? session.dictation.status.message
                    : ""}
                  message={inputMode === "voice"
                    ? isFailure(session.dictation.status)
                      ? ""
                      : statusMessage(session.dictation.status) ||
                        (session.dictation.status.transcriptKept
                          ? ""
                          : outcomeNote(session.dictation.status))
                    : session.files.status.phase ===
                        FileTranscriptionPhase.FileTranscriptionFailed
                      ? session.files.status.transcript &&
                        !session.files.status.transcriptKept
                        ? "Transcription did not finish. Any text received is kept below."
                        : ""
                      : session.files.status.phase ===
                            FileTranscriptionPhase.FileTranscriptionCompleted &&
                          !session.files.status.transcript
                        ? "No speech was detected. Choose another file or transcribe again."
                        : ""}
                  failed={inputMode === "voice"
                    ? isFailure(session.dictation.status)
                    : session.files.status.phase ===
                      FileTranscriptionPhase.FileTranscriptionFailed}
                  resultKey={`${inputMode}:${inputMode === "file" ? session.files.status.generation : session.dictation.status.generation}`}
                  mode={inputMode === "file" ? "file" : "voice"}
                  text={inputMode === "file"
                    ? session.files.status.transcript ||
                      session.files.previous
                    : (session.dictation.status.transcript ||
                      session.dictation.previous)}
                  earlier={inputMode === "voice"
                    ? !!session.dictation.status.transcriptKept ||
                      !!session.dictation.previous
                    : !!session.files.status.transcriptKept ||
                      (!session.files.status.transcript &&
                        !!session.files.previous)}
                  working={inputMode === "file" ? fileWorking : voiceActive}
                  canCopy={inputMode === "file"
                    ? session.files.status.canCopy
                    : Boolean(session.dictation.status.transcript)}
                  recovery={inputMode === "voice" &&
                    session.dictation.status.canCopy}
                  copyExpected={!!session.dictation.status.copyExpected}
                  onCopy={() =>
                    inputMode === "file"
                      ? session.files.copyFileTranscript()
                      : session.dictation.copyCurrent()}
                  onClear={() => {
                    if (inputMode === "file")
                      void session.files.clearAudioFile();
                    else void session.dictation.clearCurrent();
                  }}
                  listenDisabled={!session.speech.canListen}
                  listenBusy={session.speech.listening?.source ===
                    (inputMode === "file"
                      ? TTSSource.SourceFile
                      : TTSSource.SourceVoice) ||
                    (session.speech.status.phase === TTSPhase.Generating &&
                      session.speech.status.source ===
                        (inputMode === "file"
                          ? TTSSource.SourceFile
                          : TTSSource.SourceVoice))}
                  onListen={runtimeSettings?.textToSpeech.enabled &&
                  !voiceActive &&
                  !fileWorking
                    ? () =>
                        inputMode === "file"
                          ? session.speech.listenFileTranscript()
                          : session.speech.listenVoiceTranscript(
                              session.dictation.status.generation,
                            )
                    : undefined}
                ></CurrentResult>
              {/if}

              {#if session.editor.draft}
                {#if showReadiness && readiness}
                  <ReadinessPanel
                    local={localAvailability}
                    settingUp={session.localSetup.phase !== "idle"}
                    bind:connecting={connectingServer}
                    {reuse}
                    onReuse={() =>
                      void session.editor.reuseConnection(reusePurpose)}
                    hasConnections={!!runtimeSettings?.savedConnections.entries
                      ?.length}
                    {readiness}
                    task={inputMode === "file" ? "file" : "voice"}
                    saving={session.editor.saving ||
                      session.editor.quickSettingsPending.length > 0}
                    testing={inputMode === "file"
                      ? session.editor.sttConnectionTesting
                      : session.editor.voiceConnectionTesting}
                    completing={session.editor.setupCompleting}
                    onTestConnection={() =>
                      inputMode === "file"
                        ? session.editor.testConnection(
                            session.editor.applied,
                            "",
                          )
                        : session.editor.testVoiceConnection()}
                    onComplete={() => session.editor.completeSetup()}
                    onDismiss={() => {
                      dismissedRecoveryKey = readiness.recoveryKey;
                    }}
                    onOpenSettings={(section) => {
                      if (section === "local-runtime") openLocalRuntime();
                      else if (section === "audio") onOpenAudioSettings();
                      else if (section === "shortcuts")
                        onOpenShortcutSettings();
                      else if (section === "voice-transcription")
                        onOpenSettingsSection("voice-transcription");
                      else onOpenServerSettings();
                    }}
                  >
                    {#snippet serverSetup()}
                      {#key inputMode}<ServerSetupCard
                          {session}
                          purpose={inputMode === "file"
                            ? Purpose.Transcription
                            : Purpose.Voice}
                          disabled={quickSettingsDisabled}
                          onBack={() => (connectingServer = false)}
                          onDone={() => (connectingServer = false)}
                        />{/key}
                    {/snippet}
                    {#snippet localSetup()}
                      <LocalSetup
                        {session}
                        task={inputMode === "file" ? "file" : "voice"}
                        disabled={quickSettingsDisabled}
                        onBrowse={openLocalRuntime}
                      />
                    {/snippet}
                    {#snippet serverControls()}
                      {#if inputMode === "voice"}
                        <VoiceTranscriptionSettings
                          runtime={session.runtime}
                          onManageRuntime={openLocalRuntime}
                          editor={session.editor}
                          settings={runtimeSettings!}
                          disabled={quickSettingsDisabled ||
                            session.editor.saving}
                          onAddConnection={addConnection}
                        />
                      {:else}
                        <FileSetupControls
                          editor={session.editor}
                          settings={runtimeSettings!}
                          runtime={session.runtime}
                          disabled={quickSettingsDisabled ||
                            session.editor.saving}
                          onManageRuntime={openLocalRuntime}
                          onAddConnection={addConnection}
                        />
                      {/if}
                    {/snippet}
                  </ReadinessPanel>
                {:else if !runtimeSettings?.historyEnabled && !(workbench.bottomVisible && workbench.tab === "recent")}
                  <div class="history-note">
                    <span>History is off. Only the latest result is kept.</span>
                    <TurnOnHistory
                      link
                      editor={session.editor}
                      onOpenSettings={onOpenHistorySettings}
                    />
                  </div>
                {/if}
              {:else}
                <div
                  class="flex min-h-0 flex-1 flex-col"
                  role="status"
                  aria-label="Loading workspace"
                  aria-busy="true"
                >
                  <div
                    class="flex max-w-xl flex-col gap-3 px-3 py-4"
                    aria-hidden="true"
                  >
                    <Skeleton class="h-3 w-3/4 rounded-sm" />
                    <Skeleton class="h-3 w-full rounded-sm" />
                    <Skeleton class="h-3 w-1/2 rounded-sm" />
                  </div>
                  <span class="sr-only">Loading workspace…</span>
                </div>
              {/if}
            </div>
        </div>
      {/if}
    </div>
  </div>
</main>

<style>
  .home {
    container-type: inline-size;
    width: 100%;
    display: flex;
    min-height: 0;
    flex: 1;
    flex-direction: column;
    overflow: hidden;
  }
  .transport-frame {
    flex-shrink: 0;
  }
  .transport-frame.stage {
    display: flex;
    min-height: 0;
    flex: 1;
    overflow-y: auto;
  }
  .history-note {
    display: flex;
    flex-shrink: 0;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 4px 10px;
    padding: 10px 16px;
    font-size: 12px;
    color: var(--muted-foreground);
  }
  .workspace {
    position: relative;
    display: flex;
    min-height: 0;
    flex: 1;
    overflow: hidden;
  }
  .body {
    display: flex;
    min-width: 0;
    min-height: 0;
    flex: 1;
    flex-direction: column;
    gap: 0;
    padding: 0;
  }
  .task-main {
    height: 100%;
    display: flex;
    min-width: 0;
    min-height: 0;
    flex-direction: column;
    gap: 0;
    overflow: hidden;
    background: transparent;
  }
  .onboarding .task-main {
    overflow-y: auto;
  }
  .workflow-sidebar-shell {
    display: flex;
    width: 100%;
    height: 100%;
    min-height: 0;
  }
  .workflow-sidebar-shell :global(.workflow-settings) {
    width: 100%;
    min-height: 0;
  }
  .workflow-sidebar-shell :global(.srow) {
    flex-direction: row;
    align-items: center;
    gap: 0.5rem;
    padding-block: 0;
  }
</style>
