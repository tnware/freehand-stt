<script lang="ts">
  import { cleanupDelaysTyping } from "$lib/utils/liveDictation";
  import LocalSetup from "$lib/components/runtimes/LocalSetup.svelte";
  import ServerSetupCard from "./ServerSetupCard.svelte";
  import { Role } from "$bindings/compatibility";
  import { getWorkbenchLayout } from "$lib/workbench-layout.svelte";
  import { SETTINGS_NAVIGATION, SETTINGS_SECTIONS } from "$lib/navigation";
  import VocabularySection from "./sections/VocabularySection.svelte";
  import { setContext, tick, untrack } from "svelte";
  import {
    SETTINGS_VALIDATION,
    type SettingsValidationContext,
  } from "$lib/utils/settingsValidation";
  import PendingChangesDialog from "./PendingChangesDialog.svelte";
  import * as WindowingService from "$bindings/windowing/service";
  import SavedConnectionPicker from "$lib/components/settings/SavedConnectionPicker.svelte";
  import { Purpose } from "$bindings/savedconnection";
  import { localSetupOptions } from "$lib/utils/localSetupPlan";
  import { connectionCanServe } from "$lib/utils/connectionSetup";
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import { Button } from "$lib/components/ui/button";
  import { Skeleton } from "$lib/components/ui/skeleton";
  import Notifications from "$lib/components/shell/Notifications.svelte";
  import PaneHeader from "$lib/components/home/PaneHeader.svelte";
  import SettingsNav from "$lib/components/settings/SettingsNav.svelte";
  import VoiceTranscriptionSettings from "$lib/components/home/VoiceTranscriptionSettings.svelte";
  import AudioSection from "$lib/components/settings/sections/AudioSection.svelte";
  import GeneralSection from "$lib/components/settings/sections/GeneralSection.svelte";
  import HistorySection from "$lib/components/settings/sections/HistorySection.svelte";
  import OverlaySection from "$lib/components/settings/sections/OverlaySection.svelte";
  import ServerSection from "$lib/components/settings/sections/ServerSection.svelte";
  import ProcessingSection from "$lib/components/settings/sections/ProcessingSection.svelte";
  import ShortcutsSection from "$lib/components/settings/sections/ShortcutsSection.svelte";
  import SpeechSection from "$lib/components/settings/sections/SpeechSection.svelte";
  import { sectionByID } from "$lib/navigation";
  import type { SettingsSectionID } from "$lib/navigation";
  import type { Session } from "$lib/stores/session.svelte";
  import { State, FileTranscriptionPhase, type Settings } from "$lib/state";
  import type { Message } from "$lib/utils/messages";
  import { shortcutCapture } from "$lib/stores/shortcutCapture.svelte";

  let {
    session = $bindable(),
    visible = true,
    active = $bindable(),
    inspector = false,
    searchAllSettings = false,
    sections,
    onRevealSection,
    navigationRef = $bindable(null),
    onClose,
    onOpenRuntimes = onClose,
    onSaved = () => {},
    saveReturnsToTask = false,
    decisionOpen = false,
    onNavigate,
    onOpenConnection = (request) => {
      void WindowingService.OpenConnectionManager(request).catch((cause) =>
        session.messages.fail(cause),
      );
    },
    overlayPreviewing,
    onStartOverlayPreview,
    onStopOverlayPreview,
  }: {
    session: Session;
    visible?: boolean;
    active: SettingsSectionID;
    /** Render contextual configuration beside the workflow list. */
    inspector?: boolean;
    searchAllSettings?: boolean;
    sections?: SettingsSectionID[];
    /** Reveal an out-of-scope validation target without discarding this draft. */
    onRevealSection?: (section: SettingsSectionID) => void;
    navigationRef?: HTMLElement | null;
    onClose: () => void;
    /** Leaves configuration for the runtime pane on the rail. */
    onOpenRuntimes?: () => void;
    /** `finished` is true when this save gave the workflow its first model. */
    onSaved?: (finished: boolean) => void;
    saveReturnsToTask?: boolean;
    decisionOpen?: boolean;
    onNavigate?: (section: SettingsSectionID) => void;
    onOpenConnection?: (
      request: import("$bindings/windowing").ConnectionManagerRequest,
    ) => void;
    overlayPreviewing: boolean;
    onStartOverlayPreview: () => void;
    onStopOverlayPreview: () => void;
  } = $props();

  /** Terms are separated by newlines or commas. */
  const SPLIT_TERMS = /[\r\n,]/;
  const uid = $props.id();
  const workbench = getWorkbenchLayout();
  function sectionLabel(id: SettingsSectionID) {
    if (!inspector) return sectionByID(id).label;
    // Match the names the workflow list gives these pages.
    return (
      {
        "voice-transcription": "Transcription",
        server: "Transcription",
        general: "Text delivery",
        speech: "Voice and speed",
        history: "History settings",
      } as Partial<Record<SettingsSectionID, string>>
    )[id] ?? sectionByID(id).label;
  }
  const section = $derived(sectionByID(active));
  const sectionTitle = $derived(sectionLabel(active));
  const sharedNote = $derived(
    !inspector
      ? ""
      : active === "processing" || active === "vocabulary"
        ? "Changes apply to Voice and audio files."
        : "",
  );
  const vocabularyTermCount = $derived(
    (session.editor.draft?.vocabulary.terms ?? "")
      .split(SPLIT_TERMS)
      .map((term) => term.trim())
      .filter(Boolean).length,
  );
  const dirty = $derived(session.editor.dirty);
  const quickSavePending = $derived(
    session.editor.quickSettingsPending.length > 0,
  );
  // Quick controls save the confirmed snapshot and replace the draft on ack.
  // Keep every detailed editor read-only until that transaction has settled.
  const editingDisabled = $derived(session.editor.saving || quickSavePending);
  const speechWorkBusy = $derived(
    ![State.Idle, State.Failed].includes(session.dictation.status.state) ||
      session.files.starting ||
      [
        FileTranscriptionPhase.FileTranscriptionUploading,
        FileTranscriptionPhase.FileTranscriptionProcessing,
        FileTranscriptionPhase.FileTranscriptionStreaming,
        FileTranscriptionPhase.FileTranscriptionCancelling,
      ].includes(session.files.status.phase),
  );
  const workflowPurpose = $derived(
    active === "voice-transcription"
      ? Purpose.Voice
      : active === "server"
        ? Purpose.Transcription
        : active === "processing"
          ? Purpose.Cleanup
          : active === "speech"
            ? Purpose.Speech
            : null,
  );
  // A selected server without a model cannot run anything, so the page says so
  // instead of reporting that everything is saved.
  function modelMissing(settings: Settings | null) {
    if (!settings || !workflowPurpose) return false;
    if (!settings.savedConnections.selected?.[workflowPurpose]) return false;
    const target =
      workflowPurpose === Purpose.Voice
        ? settings.voiceTranscription
        : workflowPurpose === Purpose.Cleanup
          ? settings.postProcessing
          : workflowPurpose === Purpose.Speech
            ? settings.textToSpeech
            : settings;
    if (target.managedInstanceID || target.model.trim()) return false;
    const profiles =
      workflowPurpose === Purpose.Cleanup
        ? settings.compatibilityProfiles.postProcessing
        : workflowPurpose === Purpose.Speech
          ? settings.compatibilityProfiles.speech
          : settings.compatibilityProfiles.transcription;
    return !profiles?.find((p) => p.id === target.compatibilityProfile)
      ?.capabilities.serverLoadedModel;
  }
  const needsModel = $derived(modelMissing(session.editor.draft));
  const modelFieldID = $derived(
    active === "voice-transcription"
      ? "voice-model"
      : active === "server"
        ? "model"
        : "",
  );
  $effect(() => {
    if (!visible || !modelFieldID || editingDisabled) return;
    if (!untrack(() => modelMissing(session.editor.applied))) return;
    const id = modelFieldID;
    void tick().then(() => {
      // Never take focus from something the user is already using.
      if (document.activeElement && document.activeElement !== document.body)
        return;
      contentPane
        ?.querySelector<HTMLElement>(`#${CSS.escape(id)}`)
        ?.focus({ preventScroll: true });
    });
  });
  $effect(() => {
    const purpose = workflowPurpose;
    const id =
      purpose && session.editor.applied?.savedConnections.selected?.[purpose];
    const checking = purpose && session.editor.connectionMetadataBusy(purpose);
    if (visible && purpose && id && !checking)
      untrack(() => {
        void session.editor.ensureConnectionMetadata(purpose);
      });
  });

  let fieldsWithIssue = $state(0);
  // Said once: next to the field when the field is on this page.
  const issueAtField = $derived(
    fieldsWithIssue > 0 && active === session.editor.validationIssue?.section,
  );
  setContext<SettingsValidationContext>(SETTINGS_VALIDATION, {
    get issue() {
      return session.editor.validationIssue;
    },
    clear: () => {
      session.editor.validationIssue = null;
    },
    showAtField: () => {
      fieldsWithIssue += 1;
      return () => (fieldsWithIssue -= 1);
    },
  });

  export async function revealValidationIssue() {
    const issue = session.editor.validationIssue;
    if (!issue || session.editor.connectionDraft) return;
    pendingConnectionAction = null;
    if (!visible || (sections && !sections.includes(issue.section))) {
      onRevealSection?.(issue.section);
      await tick();
      if (!visible || session.editor.connectionDraft) return;
    }
    active = issue.section;
    await tick();
    // Voice validation currently identifies the workflow, rather than an individual option.
    if (issue.field === "voice-transcription") {
      for (const details of contentPane?.querySelectorAll("details") ?? [])
        details.open = true;
    }
    const control = issue.control
      ? contentPane?.querySelector<HTMLElement>(`#${CSS.escape(issue.control)}`)
      : null;
    for (
      let parent = control?.parentElement;
      parent;
      parent = parent.parentElement
    ) {
      if (parent instanceof HTMLDetailsElement) parent.open = true;
    }
    const target = control?.matches(
      "input, button, textarea, select, [tabindex]",
    )
      ? control
      : (control?.querySelector<HTMLElement>(
          "input, button, textarea, select, [tabindex]",
        ) ??
        [
          ...(control?.parentElement?.querySelectorAll<HTMLElement>("button") ??
            []),
        ].at(-1));
    const focus =
      target && !target.matches(":disabled, [aria-disabled=true]")
        ? target
        : contentPane?.querySelector<HTMLElement>("#settings-page-heading");
    focus?.focus({ preventScroll: true });
    focus?.scrollIntoView({ block: "nearest", behavior: "instant" });
  }

  let contentPane = $state<HTMLDivElement | null>(null);
  let headingHeight = $state(0);
  const contentKey = $derived(
    `${active}/${active === "connections" ? (session.editor.connectionDraft?.id ?? "list") : "section"}`,
  );
  $effect(() => {
    if (visible && contentKey)
      contentPane?.scrollTo({ top: 0, left: 0, behavior: "instant" });
  });
  let pendingConnectionAction = $state<(() => void) | null>(null);
  export function blocksNavigation(): boolean {
    return pendingConnectionAction !== null;
  }
  function withSavedSettings(action: () => void) {
    if (editingDisabled) return;
    if (session.editor.runtimeDirty) pendingConnectionAction = action;
    else action();
  }
  function addConnection(purpose: Purpose) {
    withSavedSettings(() => {
      onOpenConnection({ id: "", purpose, create: true });
    });
  }
  async function continueConnection(save: boolean) {
    if (editingDisabled) return;
    if (save) {
      if (!(await session.editor.save())) {
        await revealValidationIssue();
        return;
      }
      shortcutCapture.markSaved();
    }
    if (!save) session.editor.discardSettingsDraft();
    const action = pendingConnectionAction;
    pendingConnectionAction = null;
    action?.();
  }
  $effect(() => {
    if (!visible) pendingConnectionAction = null;
  });
  setContext(SETTINGS_NAVIGATION, selectSection);
  function browseConnections() {
    withSavedSettings(() => {
      onOpenConnection({
        id: "",
        purpose: workflowPurpose ?? Purpose.$zero,
        create: false,
      });
    });
  }
  function selectSection(id: SettingsSectionID) {
    if (sections && !sections.includes(id)) {
      onNavigate?.(id);
      return;
    }
    if (onNavigate) {
      onNavigate(id);
      return;
    }
    if (id === "connections") {
      browseConnections();
      return;
    }
    active = id;
    if (id === "audio") void session.editor.refreshDevices();
  }
  async function saveSettings() {
    if (editingDisabled) return;
    const finished = modelMissing(session.editor.applied) && !needsModel;
    if (await session.editor.save()) {
      shortcutCapture.markSaved();
      onSaved(finished);
    } else await revealValidationIssue();
  }

  // Settings has no transport to state its own progress, so the channel carries
  // both outcomes of whatever you just pressed.
  const messages = $derived.by(() => {
    const out: Message[] = [];
    if (session.messages.info) {
      out.push({
        id: "system-info",
        tone: "info",
        source: "system",
        text: session.messages.info,
        onDismiss: () => session.messages.dismissInfo(),
      });
    }
    if (session.messages.error) {
      out.push({
        id: "error",
        tone: "error",
        source: "action",
        text: session.messages.error,
        onDismiss: () => session.messages.dismissError(),
      });
    }
    if (session.messages.notice) {
      out.push({
        id: "notice",
        tone: "success",
        source: "action",
        text: session.messages.notice,
        onDismiss: () => session.messages.dismissNotice(),
      });
    }
    return out;
  });
</script>

<div class="flex min-h-0 min-w-0 flex-1 overflow-hidden">
  {#if !inspector}<SettingsNav
      {searchAllSettings}
      counts={{
        connections:
          session.editor.draft?.savedConnections.entries?.length ?? 0,
        ...(vocabularyTermCount ? { vocabulary: vocabularyTermCount } : {}),
      }}
      {active}
      {sections}
      onSelect={selectSection}
      bind:navigationRef
      invalidSection={session.editor.validationIssue?.section}
    />{/if}

  <div class="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
    <div
      bind:this={contentPane}
      style:scroll-padding-top={`${headingHeight + 16}px`}
      class="min-h-0 flex-1 overflow-y-auto overscroll-contain pl-5 pr-2.5 pb-6 [scrollbar-gutter:stable]"
    >
      <section
        aria-labelledby="settings-section-title"
        class="settings-page @container"
      >
        <PaneHeader
          title={sectionTitle}
          icon={section.icon}
          headingID="settings-page-heading"
          focusable
          bind:height={headingHeight}
          class="sticky top-0 z-10 -ml-5 -mr-2.5 bg-background"
        />
        {#if sharedNote}
          <p class="form-help max-w-none pt-2 pb-1">{sharedNote}</p>
        {/if}
        <h2
          id="settings-section-title"
          class="sr-only"
          aria-live="polite"
          aria-atomic="true"
        >
          {sectionTitle.endsWith("settings")
            ? sectionTitle
            : `${sectionTitle} settings`}
        </h2>
        {#if messages.length && pendingConnectionAction === null && !decisionOpen}<Notifications
            {messages}
          />{/if}
        {#if session.editor.validationIssue}
          <div
            class={issueAtField
              ? "sr-only"
              : "flex flex-wrap items-center gap-2 border-l-2 border-destructive pl-3 text-[13px]"}
          >
            <p
              id="settings-validation-message"
              role="alert"
              class="text-destructive"
            >
              {sectionByID(session.editor.validationIssue.section).label}: {session
                .editor.validationIssue.message}
            </p>
            {#if active !== session.editor.validationIssue.section}
              <Button variant="link" size="sm" onclick={revealValidationIssue}>
                Review {sectionByID(session.editor.validationIssue.section)
                  .label}
              </Button>
            {/if}
          </div>
        {/if}

        <fieldset
          class="settings-stack m-0 border-0 p-0"
          aria-label="Settings fields"
          disabled={editingDisabled}
          inert={quickSavePending}
        >
          {#if session.editor.draft}
            {const servers = $derived(session.editor.draft.savedConnections.entries?.some(
              (entry) =>
                !entry.builtIn &&
                !!workflowPurpose &&
                (entry.uses?.includes(workflowPurpose) ||
                  // Saved for another workflow, and able to do this one too.
                  (!!session.editor.applied &&
                    connectionCanServe(
                      session.editor.applied,
                      entry,
                      workflowPurpose,
                    ))),
            ))}
            {const unset =
              $derived(!!workflowPurpose &&
              !session.editor.draft.savedConnections.selected?.[workflowPurpose])}
            {const localTask =
              $derived(active === "processing"
                ? "cleanup"
                : active === "speech"
                  ? "speech"
                  : active === "server"
                    ? "file"
                    : "voice")}
            <!-- Not every computer can run a model for every task. -->
            {const canRunHere =
              $derived(session.localSetup.phase !== "idle" ||
              localSetupOptions(session.runtime.providers, localTask).length > 0)}
            {#if active === "processing" && cleanupDelaysTyping(session.editor.draft)}
              <p class="form-note">
                {session.editor.draft.postProcessing.enabled
                  ? "Cleanup is on, so text is typed when you stop, not as you speak."
                  : "You have words typed as you speak. With cleanup on, text is typed when you stop instead."}
                It needs the whole text first. You still see your words while
                you talk.
              </p>
            {/if}
            {#if unset && workflowPurpose}
              <!-- Finishing also turns the feature on: that is why it was chosen. -->
              <div class="space-y-2.5 pb-3">
                {#if canRunHere}<h3 class="content-section-title">
                  Run {active === "processing"
                    ? "cleanup"
                    : active === "speech"
                      ? "text to speech"
                      : "transcription"} on this computer
                </h3>
                <LocalSetup
                  {session}
                  task={localTask}
                  disabled={editingDisabled}
                  label="Local setup"
                />{/if}
                <h3 class={["content-section-title", canRunHere && "pt-4"]}>
                  {canRunHere ? "Or use a server" : "Use a server"}
                </h3>
                {#if !servers}{#key workflowPurpose}<ServerSetupCard
                      {session}
                      purpose={workflowPurpose}
                      disabled={editingDisabled}
                    />{/key}{/if}
              </div>
            {/if}
            {#if workflowPurpose && (!unset || servers)}
              <SavedConnectionPicker
                runtimeInstances={session.runtime.instances}
                catalog={session.editor.draft.savedConnections}
                purpose={active === "voice-transcription"
                  ? Purpose.Voice
                  : active === "server"
                    ? Purpose.Transcription
                    : active === "processing"
                      ? Purpose.Cleanup
                      : Purpose.Speech}
                dirty={session.editor.dirty}
                busy={editingDisabled}
                onChange={async (change) => {
                  if (!session.editor.runtimeDirty)
                    return session.editor.changeConnection(change);
                  withSavedSettings(() => {
                    void session.editor.changeConnection(change);
                  });
                  return false;
                }}
                onAdd={() =>
                  addConnection(
                    active === "voice-transcription"
                      ? Purpose.Voice
                      : active === "server"
                        ? Purpose.Transcription
                        : active === "processing"
                          ? Purpose.Cleanup
                          : Purpose.Speech,
                  )}
                onBrowse={browseConnections}
                onManage={() =>
                  withSavedSettings(() => {
                    const purpose =
                      active === "voice-transcription"
                        ? Purpose.Voice
                        : active === "server"
                          ? Purpose.Transcription
                          : active === "processing"
                            ? Purpose.Cleanup
                            : Purpose.Speech;
                    const c =
                      session.editor.applied?.savedConnections.entries?.find(
                        (c) =>
                          c.id ===
                          session.editor.applied?.savedConnections.selected?.[
                            purpose
                          ],
                      );
                    onOpenConnection({
                      id: c?.id ?? "",
                      purpose,
                      create: false,
                    });
                  })}
              />
            {/if}
            {#if active === "local-runtime"}
              <!-- The runtime inventory has a place of its own on the rail, with
                 room for the model table and the process output drawer. One
                 screen, one implementation: this points at it rather than
                 rendering a second, smaller copy here. -->
              <div class="border-y border-hairline py-3">
                <p class="text-[13px] text-secondary-foreground">
                  Local models have their own page. Download, switch and remove
                  them there.
                </p>
                <Button class="mt-3" size="sm" onclick={onOpenRuntimes}
                  >Open Local models</Button
                >
              </div>
            {:else if active === "connections"}
              <Button onclick={browseConnections}>Open Servers</Button>
            {:else if active === "voice-transcription"}
              {#if session.editor.draft.savedConnections.selected?.voice}
                <VoiceTranscriptionSettings
                  runtime={session.runtime}
                  onManageRuntime={() => selectSection("local-runtime")}
                  editor={session.editor}
                  onOpenDelivery={() => selectSection("general")}
                  onOpenOverlay={() => selectSection("overlay")}
                  settings={session.editor.draft}
                  draft
                  disabled={editingDisabled}
                  onAddConnection={addConnection}
                />
              {/if}
            {:else if active === "vocabulary"}
              <VocabularySection
                settings={session.editor.draft}
                onChange={(patch) =>
                  !editingDisabled &&
                  Object.assign(session.editor.draft!.vocabulary, patch)}
                disabled={editingDisabled}
              />
            {:else if active === "general"}
              <GeneralSection
                bind:settings={session.editor.draft}
                deliveryOnly={inspector}
              />
            {:else if active === "shortcuts"}
              <ShortcutsSection
                bind:settings={session.editor.draft}
                status={session.dictation.status}
                busy={session.busy}
                capture={shortcutCapture}
              />
            {:else if active === "audio"}
              <AudioSection
                bind:settings={session.editor.draft}
                devices={session.editor.devices}
                microphoneChoice={session.editor.microphoneChoice}
                busy={session.editor.devicesBusy}
                onChooseMicrophone={(choice) =>
                  session.editor.chooseMicrophone(choice)}
                onRefreshDevices={() => session.editor.refreshDevices()}
              />
            {:else if active === "overlay"}
              <OverlaySection
                bind:settings={session.editor.draft}
                previewing={overlayPreviewing}
                canPreview={session.dictation.status.state === State.Idle ||
                  session.dictation.status.state === State.Failed}
                onStartPreview={onStartOverlayPreview}
                onStopPreview={onStopOverlayPreview}
              />
            {:else if active === "server"}
              {#if session.editor.draft.savedConnections.selected?.stt}
                <ServerSection
                  runtime={session.runtime}
                  onManageRuntime={() => selectSection("local-runtime")}
                  onEnter={() =>
                    void session.editor.ensureConnectionMetadata(
                      Purpose.Transcription,
                      true,
                    )}
                  metadataStatus={session.editor.connectionMetadataStatus(
                    Purpose.Transcription,
                  )}
                  connectionStale={session.editor.connectionResultStale(
                    Purpose.Transcription,
                  )}
                  draftModels={session.editor.modelDraftIDs(
                    Purpose.Transcription,
                  )}
                  onChooseModel={(model) =>
                    session.editor.chooseModel(Purpose.Transcription, model)}
                  onForgetModel={() =>
                    session.editor.forgetModel(Purpose.Transcription)}
                  bind:settings={session.editor.draft}
                  connection={session.editor.connection}
                  busy={session.editor.sttConnectionTesting}
                  onTestConnection={() => session.editor.testConnection()}
                />
              {/if}
            {:else if active === "processing"}
              {#if session.editor.draft.savedConnections.selected?.cleanup}
                <ProcessingSection
                  runtime={session.runtime}
                  onManageRuntime={() => selectSection("local-runtime")}
                  onEnter={() =>
                    void session.editor.ensureConnectionMetadata(
                      Purpose.Cleanup,
                      true,
                    )}
                  metadataStatus={session.editor.connectionMetadataStatus(
                    Purpose.Cleanup,
                  )}
                  connectionStale={session.editor.connectionResultStale(
                    Purpose.Cleanup,
                  )}
                  draftModels={session.editor.modelDraftIDs(Purpose.Cleanup)}
                  onChooseModel={(model) =>
                    session.editor.chooseModel(Purpose.Cleanup, model)}
                  onForgetModel={() =>
                    session.editor.forgetModel(Purpose.Cleanup)}
                  bind:settings={session.editor.draft}
                  profiles={session.editor.processingProfiles}
                  connection={session.editor.processingConnection}
                  busy={session.editor.processingConnectionTesting}
                  onTestConnection={() =>
                    session.editor.testPostProcessingConnection()}
                />
              {/if}
            {:else if active === "speech"}
              {#if session.editor.draft.savedConnections.selected?.speech}
                <SpeechSection
                  runtime={session.runtime}
                  onManageRuntime={() => selectSection("local-runtime")}
                  onEnter={() =>
                    void session.editor.ensureConnectionMetadata(
                      Purpose.Speech,
                      true,
                    )}
                  metadataStatus={session.editor.connectionMetadataStatus(
                    Purpose.Speech,
                  )}
                  voices={session.editor.voices}
                  voicesBusy={session.editor.voicesBusy}
                  onDiscoverVoices={() => session.editor.discoverVoices()}
                  connectionStale={session.editor.connectionResultStale(
                    Purpose.Speech,
                  )}
                  draftModels={session.editor.modelDraftIDs(Purpose.Speech)}
                  onChooseModel={(model) =>
                    session.editor.chooseModel(Purpose.Speech, model)}
                  onForgetModel={() =>
                    session.editor.forgetModel(Purpose.Speech)}
                  bind:settings={session.editor.draft}
                  status={session.speech.status}
                  busy={session.speech.previewing}
                  connection={session.editor.ttsConnection}
                  connectionBusy={session.editor.ttsConnectionTesting}
                  canPreview={session.dictation.status.state === State.Idle &&
                    !session.files.status.canCancel}
                  onPreview={() => {
                    if (session.editor.draft)
                      void session.speech.previewVoice(session.editor.draft);
                  }}
                  onStop={() => session.speech.stopTTS()}
                  onClear={() => session.speech.clearTTSAudio()}
                  onTestConnection={() =>
                    session.editor.testTextToSpeechConnection()}
                />
              {/if}
            {:else if active === "history"}
              <HistorySection
                bind:settings={session.editor.draft}
                enabled={session.editor.applied?.historyEnabled ?? false}
                entries={session.history.entries}
                onCopy={(id) => session.history.copyHistoryEntry(id)}
                onCopyVersion={(id, version) =>
                  session.history.copyHistoryEntryVersion(id, version)}
                onDelete={(id) => session.history.deleteHistoryEntry(id)}
                onClear={() => session.history.clearHistory()}
              />
            {/if}
          {:else}
            <Skeleton class="h-9 w-full" />
            <Skeleton class="h-9 w-full" />
            <Skeleton class="h-24 w-full" />
          {/if}
        </fieldset>
      </section>
    </div>

    <div
      class="flex min-h-11 shrink-0 flex-wrap items-center justify-end gap-2 border-t border-hairline px-5 py-2"
    >
      {#if session.editor.draft}
        <span
          class="mr-auto flex items-center gap-2 text-xs text-muted-foreground"
          aria-live="polite"
          aria-atomic="true"
        >
          <span
            class="save-dot"
            data-pending={dirty || editingDisabled || needsModel
              ? ""
              : undefined}
            aria-hidden="true"
          ></span>
          <span>
            {quickSavePending
              ? "Applying quick settings…"
              : session.editor.saving
                ? "Saving changes…"
                : needsModel
                  ? "Choose a model to finish setting this up"
                  : dirty
                    ? "Unsaved changes"
                    : "All changes saved"}
          </span>
        </span>
        {#if session.editor.runtimeDirty && active !== "connections"}
          <Button
            variant="ghost"
            disabled={editingDisabled}
            onclick={() => {
              if (!editingDisabled) session.editor.discardSettingsDraft();
            }}>Discard changes</Button
          >
        {/if}
        <Button variant="outline" disabled={editingDisabled} onclick={onClose}
          >Done</Button
        >
        {#if active !== "connections"}<Button
            disabled={editingDisabled ||
              session.busy ||
              shortcutCapture.capturing ||
              !dirty}
            onclick={saveSettings}
          >
            {#if session.editor.saving}
              <LoaderCircleIcon data-icon="inline-start" class="animate-spin" />
            {/if}
            {session.editor.saving
              ? "Saving…"
              : saveReturnsToTask && !inspector
                ? "Save and return"
                : "Save"}
          </Button>{/if}
      {:else}
        <Button variant="outline" disabled={editingDisabled} onclick={onClose}
          >Done</Button
        >
      {/if}
    </div>
  </div>
</div>

<PendingChangesDialog
  open={pendingConnectionAction !== null}
  busy={editingDisabled}
  title="Save settings before continuing?"
  description="Your model and task edits have not been applied. Save them, or discard them before continuing."
  error={session.messages.error}
  discardLabel="Discard and continue"
  discardVariant="secondary"
  saveLabel="Save and continue"
  onKeepEditing={() => (pendingConnectionAction = null)}
  onDiscard={() => continueConnection(false)}
  onSave={() => continueConnection(true)}
/>

<style>
  .settings-page {
    display: flex;
    width: 100%;
    max-width: var(--settings-measure, 52rem);
    flex-direction: column;
    gap: 12px;
  }
  .save-dot {
    width: 6px;
    height: 6px;
    flex-shrink: 0;
    border-radius: 999px;
    background: var(--success);
  }
  .save-dot[data-pending] {
    background: var(--warning);
  }
</style>
