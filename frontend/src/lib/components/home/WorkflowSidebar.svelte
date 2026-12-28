<script lang="ts">
  import { textDelivery } from "$lib/utils/liveDictation";
  import type { SettingsSectionID } from "$lib/navigation";
  import SidebarHeader from "$lib/components/shell/SidebarHeader.svelte";
  import ProviderIcon from "$lib/components/ProviderIcon.svelte";
  import { microphoneChoiceFor, microphoneLabel } from "$lib/utils/microphone";
  import { Switch } from "$lib/components/ui/switch";
  import RuntimeStatus from "$lib/components/common/RuntimeStatus.svelte";
  import { Role } from "$bindings/compatibility";
  import {
    runtimeModelFor,
    runtimePresentation,
  } from "$lib/utils/managedRuntime";
  import type { Session } from "$lib/stores/session.svelte";
  import { Purpose } from "$bindings/savedconnection";
  import { FileTranscriptionPhase } from "$lib/state";

  let {
    session,
    workflow,
    title,
    openSection = null,
    onShowWork,
    onOpenSection,
    disabled = false,
    editing = false,
  }: {
    session: Session;
    workflow: "voice" | "file" | "tts";
    title: string;
    /** The settings page showing in the main area; null while working. */
    openSection?: SettingsSectionID | null;
    onShowWork: () => void;
    onOpenSection: (section: SettingsSectionID) => void;
    disabled?: boolean;
    editing?: boolean;
  } = $props();
  const uid = $props.id();
  const settings = $derived(session.editor.applied ?? session.editor.draft);
  const purpose = $derived(
    workflow === "voice"
      ? Purpose.Voice
      : workflow === "tts"
        ? Purpose.Speech
        : Purpose.Transcription,
  );
  const config = $derived(
    workflow === "voice"
      ? settings?.voiceTranscription
      : workflow === "tts"
        ? settings?.textToSpeech
        : settings,
  );
  const connection = $derived(
    settings?.savedConnections.entries?.find(
      (entry) => entry.id === settings.savedConnections.selected?.[purpose],
    ),
  );
  const instance = $derived(
    session.runtime.statusFor(config?.managedInstanceID ?? ""),
  );
  const runtimeView = $derived(
    runtimePresentation(
      instance?.status,
      undefined,
      session.runtime.pendingFor(config?.managedInstanceID ?? ""),
    ),
  );
  const profiles = $derived(
    workflow === "tts"
      ? settings?.compatibilityProfiles.speech
      : settings?.compatibilityProfiles.transcription,
  );
  const backend = $derived(
    profiles?.find((profile) => profile.id === config?.compatibilityProfile),
  );
  const managed = $derived(!!config?.managedInstanceID);
  const modelID = $derived(
    managed
      ? runtimeModelFor(
          instance?.instance,
          workflow === "tts" ? Role.Speech : Role.Transcription,
        )
      : (config?.model ?? ""),
  );
  const modelName = $derived(
    managed
      ? instance?.status.models?.find((model) => model.id === modelID)?.name ||
          modelID
      : modelID,
  );
  const serverLoaded = $derived(
    !!backend?.capabilities.serverLoadedModel &&
      !(workflow === "voice" && backend?.capabilities.realtime),
  );
  const engine = $derived(
    managed
      ? session.runtime.providers.find(
          (provider) => provider.id === instance?.instance.provider,
        )?.name || "Local model"
      : backend?.label || "Server",
  );
  const fileWorking = $derived(
    [
      FileTranscriptionPhase.FileTranscriptionUploading,
      FileTranscriptionPhase.FileTranscriptionProcessing,
      FileTranscriptionPhase.FileTranscriptionStreaming,
      FileTranscriptionPhase.FileTranscriptionCancelling,
    ].includes(session.files.status.phase),
  );
  const controlsDisabled = $derived(
    disabled ||
      editing ||
      session.editor.dirty ||
      session.editor.saving ||
      !session.editor.applied ||
      session.editor.quickSettingsPending.length > 0 ||
      !!settings?.configuration.recoveryRequired,
  );
  const optionsSection = $derived<SettingsSectionID>(
    workflow === "voice"
      ? "voice-transcription"
      : workflow === "tts"
        ? "speech"
        : "server",
  );
  const SPLIT_TERMS = /[\r\n,]/;
  const vocabularyValue = $derived.by(() => {
    const vocabulary = settings?.vocabulary;
    if (!vocabulary) return "";
    if (!(workflow === "voice" ? vocabulary.voice : vocabulary.files))
      return "Off";
    const count = vocabulary.terms
      .split(SPLIT_TERMS)
      .filter((term) => term.trim()).length;
    return count === 1 ? "1 word" : count ? `${count} words` : "Empty";
  });
  /** Every page of this workflow, each with the choice it currently holds. */
  const pages = $derived.by(() => {
    if (!settings) return [];
    const cleanup = {
      id: "processing" as const,
      label: "Cleanup",
      name: "Transcript cleanup settings",
      value:
        workflow === "file" && session.files.labelSpeakers
          ? "Off for speakers"
          : !settings.postProcessing.enabled
            ? "Off"
            : settings.savedConnections.selected?.cleanup
              ? "On"
              : "Not set up",
    };
    const vocabulary = {
      id: "vocabulary" as const,
      label: "Vocabulary",
      name: "Personal vocabulary settings",
      value: vocabularyValue,
    };
    if (workflow === "tts") return [];
    if (workflow === "file") return [cleanup, vocabulary];
    return [
      {
        id: "audio" as const,
        label: "Microphone",
        name: "Microphone settings",
        value: microphoneLabel(
          microphoneChoiceFor(settings.microphoneID),
          session.editor.devices,
        ).replace(/^System default microphone$/, "System default"),
      },
      cleanup,
      vocabulary,
      {
        id: "general" as const,
        label: "Text delivery",
        name: "Output settings",
        value: {
          speaking: "As you speak",
          stopping: "When I stop",
          copying: "Copy myself",
        }[textDelivery(settings)],
      },
      {
        id: "overlay" as const,
        label: "Overlay",
        name: "Recording overlay settings",
        value: settings.overlayEnabled ? "On" : "Off",
      },
    ];
  });
</script>

<aside
  class="workflow-settings flex w-[252px] shrink-0 flex-col border-r border-hairline bg-layer-fill"
  aria-label={`${title} settings`}
>
  <SidebarHeader {title} />
  <div class="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 py-3">
    <button
      type="button"
      class="page-row"
      aria-current={openSection === null ? "true" : undefined}
      onclick={() => {
        if (openSection !== null) onShowWork();
      }}
    >
      <span class="page-label"
        >{workflow === "voice"
          ? "Dictate"
          : workflow === "file"
            ? "Transcribe a file"
            : "Write and listen"}</span
      >
    </button>
    {#if settings && config}
      <nav class="mt-5" aria-label={`${title} setup`}>
        <p class="page-group mb-1">Setup</p>
        <button
          type="button"
          class="page-row page-model"
          {disabled}
          aria-label={workflow === "tts"
            ? "Speech voice settings"
            : "Transcription settings"}
          aria-describedby={`${uid}-model`}
          aria-current={openSection === optionsSection ? "true" : undefined}
          onclick={() => onOpenSection(optionsSection)}
        >
          <span class="page-label"
            >{workflow === "tts" ? "Voice and speed" : "Transcription"}</span
          >
          <span id={`${uid}-model`} class="page-model-detail">
            <span class="page-model-name">
              {#if connection}<ProviderIcon
                  profile={managed
                    ? instance?.instance.provider
                    : config.compatibilityProfile}
                  size={16}
                />{/if}
              <span class="min-w-0 [overflow-wrap:anywhere]"
                >{!connection
                  ? "Choose a model"
                  : modelName ||
                    (!managed && serverLoaded
                      ? "Server-loaded model"
                      : "Choose a model")}</span
              >
            </span>
            <span class="[overflow-wrap:anywhere]"
              >{connection?.name || "Not set up"}</span
            >
            {#if workflow === "tts" && settings.textToSpeech.voice}<span
                class="[overflow-wrap:anywhere]"
                >{settings.textToSpeech.voice}</span
              >{/if}
            {#if connection && managed}
              <span role="status" aria-label="Local model status">
                <RuntimeStatus
                  view={runtimeView}
                  loading={!instance && session.runtime.loading}
                  label={!instance && session.runtime.loading
                    ? "Checking"
                    : runtimeView.label}
                />
              </span>
            {/if}
          </span>
        </button>
        {#each pages as page (page.id)}
          <button
            type="button"
            class="page-row"
            {disabled}
            aria-label={page.name}
            aria-describedby={page.value ? `${uid}-${page.id}` : undefined}
            aria-current={openSection === page.id ? "true" : undefined}
            onclick={() => onOpenSection(page.id)}
          >
            <span class="page-label">{page.label}</span>
            {#if page.value}<span
                id={`${uid}-${page.id}`}
                class="page-value"
                title={page.value}>{page.value}</span
              >{/if}
          </button>
        {/each}
        {#if workflow === "file"}
          <div class="page-row">
            <span class="page-label">Show text as it arrives</span>
            <Switch
              class="ml-auto"
              checked={session.files.streamingEnabled}
              onCheckedChange={(next) => {
                if (
                  !controlsDisabled &&
                  !session.files.selectionBusy &&
                  !fileWorking
                )
                  session.files.streamingPreferred = next;
              }}
              disabled={controlsDisabled ||
                session.files.selectionBusy ||
                fileWorking ||
                session.files.labelSpeakers ||
                session.files.status.streamingUnavailable}
              aria-label="Stream partial results"
            />
          </div>
        {/if}
      </nav>
    {/if}
  </div>
</aside>

<style>
  .page-group {
    padding-inline: 0.5rem;
    font-size: 11px;
    font-weight: 500;
    color: var(--muted-foreground);
  }
  .page-row {
    position: relative;
    display: flex;
    align-items: center;
    gap: 0.75rem;
    width: 100%;
    min-height: 2rem;
    padding: 0.25rem 0.5rem;
    border-radius: var(--radius-md);
    text-align: left;
    font-size: 13px;
  }
  button.page-row:hover:not(:disabled) {
    background: var(--subtle-fill-hover);
  }
  button.page-row:focus-visible {
    outline: 2px solid var(--ring);
    outline-offset: -1px;
  }
  button.page-row:disabled {
    opacity: 0.6;
  }
  .page-row[aria-current="true"] {
    background: var(--accent-wash-strong);
    font-weight: 600;
  }
  .page-label {
    flex-shrink: 0;
  }
  .page-value {
    min-width: 0;
    margin-left: auto;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12px;
    font-weight: 400;
    color: var(--muted-foreground);
  }
  .page-model {
    flex-direction: column;
    align-items: stretch;
    gap: 0.25rem;
    padding-block: 0.5rem;
  }
  .page-model-detail {
    display: flex;
    flex-direction: column;
    gap: 0.125rem;
    font-size: 12px;
    font-weight: 400;
    color: var(--muted-foreground);
  }
  .page-model-name {
    display: flex;
    align-items: center;
    gap: 0.375rem;
    color: var(--foreground);
  }
</style>
