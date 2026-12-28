<script lang="ts">
  import { liveDictationBlocked, liveDictationPatch } from "$lib/utils/liveDictation";
  import LiveDictationSummary from "../settings/LiveDictationSummary.svelte";
  import ModelSelectionSummary from "$lib/components/settings/ModelSelectionSummary.svelte";
  import NeMoTranscriptionControls from "../settings/NeMoTranscriptionControls.svelte";
  import SettingsCard from "../settings/SettingsCard.svelte";
  import SettingsDisclosure from "../settings/SettingsDisclosure.svelte";
  import RuntimeModelPicker from "../settings/RuntimeModelPicker.svelte";
  import QuickSaveStatus from "../settings/QuickSaveStatus.svelte";
  import VocabularyLink from "$lib/components/settings/VocabularyLink.svelte";
  import ModelProfilePicker from "../settings/ModelProfilePicker.svelte";
  import { ID } from "$bindings/modelprofile";
  import LanguagePicker from "$lib/components/settings/LanguagePicker.svelte";
  import { rememberedModels, voiceRealtime } from "$lib/utils/modelSettings";
  import { Purpose } from "$bindings/savedconnection";
  import type { Settings } from "$lib/state";
  import type { QuickSettingsPatch } from "$lib/utils/settingsDraft";
  import type { SettingsEditor } from "$lib/stores/editor.svelte";
  import ConnectionSelect from "$lib/components/settings/ConnectionSelect.svelte";
  import { Switch } from "$lib/components/ui/switch";
  import { Input } from "$lib/components/ui/input";
  import { Textarea } from "$lib/components/ui/textarea";
  import type { ManagedRuntimeState } from "$lib/stores/managed-runtime.svelte";
  import ManagedRuntimeControls from "./ManagedRuntimeControls.svelte";
  import SidebarSettingsLink from "./SidebarSettingsLink.svelte";

  let {
    editor,
    settings: suppliedSettings,
    disabled,
    draft: draftMode = false,
    setup: setupMode = false,
    sidebar = false,
    onOpenAdvanced,
    onOpenDelivery,
    onOpenOverlay,
    onAddConnection,
    runtime,
    runtimeWorkBusy = false,
    onManageRuntime = () => {},
  }: {
    editor: SettingsEditor;
    settings: Settings;
    disabled: boolean;
    draft?: boolean;
    setup?: boolean;
    /** Flat applied controls for the workflow sidebar; advanced options remain in the inspector. */
    sidebar?: boolean;
    onOpenAdvanced?: () => void;
    onOpenDelivery?: () => void;
    onOpenOverlay?: () => void;
    onAddConnection: (purpose: Purpose) => void;
    runtime?: ManagedRuntimeState;
    runtimeWorkBusy?: boolean;
    onManageRuntime?: () => void;
  } = $props();
  const uid = $props.id();
  const draft = $derived(draftMode && !sidebar);
  const setup = $derived(setupMode && !sidebar);
  const settings = $derived(
    sidebar ? (editor.applied ?? suppliedSettings) : suppliedSettings,
  );
  // The workspace remains mounted while Settings is open. Draft controls keep
  // their validation IDs; quick/setup controls need their own label targets.
  const controlID = (id: string) => (draft ? id : `${uid}-${id}`);
  const cfg = $derived(settings.voiceTranscription);
  const instanceID = $derived(cfg.managedInstanceID ?? "");
  const managed = $derived(!!instanceID);
  const row = $derived(runtime?.statusFor(instanceID));
  const localModel = $derived(
    row?.status.models?.find((model) => model.id === row.instance.model),
  );
  let profileNotice = $state("");
  const backend = $derived(
    settings.compatibilityProfiles.transcription?.find(
      (p) => p.id === cfg.compatibilityProfile,
    ),
  );
  const serverLoaded = $derived(
    backend?.capabilities.serverLoadedModel && !backend?.capabilities.realtime,
  );
  const profile = $derived(
    managed
      ? (localModel?.behavior ??
          settings.modelProfiles.voiceTranscription?.find(
            (p) => p.id === cfg.modelProfile,
          ))
      : settings.modelProfiles.voiceTranscription?.find(
          (p) => p.id === cfg.modelProfile,
        ),
  );
  function chooseProfile(value: string) {
    const selected = settings.modelProfiles.voiceTranscription?.find(
      (p) => p.id === value,
    );
    if (!selected || selected.id === cfg.modelProfile) return;
    const language =
      selected.languages?.length &&
      !selected.languages.some((l) => l.code === cfg.language)
        ? (selected.languages[0]?.code ?? "auto")
        : cfg.language;
    profileNotice =
      language !== cfg.language
        ? `The previous language is unavailable. ${selected.languages?.find((l) => l.code === language)?.label ?? language} selected.`
        : "";
    const realtime = voiceRealtime(settings, selected.id, cfg.realtime);
    const live =
      realtime && !cfg.realtime ? liveDictationPatch(true) : undefined;
    save({
      ...live,
      voiceTranscription: {
        ...live?.voiceTranscription,
        language,
        modelProfile: selected.id,
        realtime,
        transcriptionOptions: {
          nemo: {
            disablePunctuation: false,
            normalize: false,
            profanityFilter: false,
            endpointingMilliseconds: 0,
          },
          prompt: "",
          temperatureOverride: false,
          temperature: 0,
        },
      },
    });
  }
  const connectionID = $derived(
    settings.savedConnections.selected?.[Purpose.Voice] ?? "",
  );
  const busy = $derived(
    disabled ||
      (sidebar &&
        (!editor.applied ||
          editor.dirty ||
          editor.quickSettingsPending.length > 0 ||
          settings.configuration.recoveryRequired)) ||
      (managed && runtime?.isBusy(instanceID)) ||
      editor.saving ||
      editor.isQuickSettingsPending("voice-transcription"),
  );
  const testing = $derived(editor.voiceConnectionTesting);
  const availableModels = $derived(
    editor.currentVoiceConnection?.modelIDs ?? [],
  );
  const realtimeAvailable = $derived(
    !!profile?.capabilities.realtime && !!backend?.capabilities.realtime,
  );
  // This model has no other mode, so there is nothing to switch.
  const liveOnly = $derived(
    !!settings.modelProfiles.voiceLiveOnly?.includes(cfg.modelProfile),
  );
  const maxLiveMinutes = $derived(
    Math.floor(
      (settings.modelProfiles.voiceTranscription?.find(
        (p) => p.id === cfg.modelProfile,
      )?.maxRealtimeSeconds ?? 0) / 60,
    ),
  );
  function chooseModel(model: string) {
    if (busy || managed) return false;
    return draft
      ? editor.chooseModel(Purpose.Voice, model)
      : editor.updateQuickSettings(
          { voiceTranscription: { model } },
          "voice-transcription",
        );
  }
  function save(patch: QuickSettingsPatch) {
    if (busy) return;
    if (draft) {
      const { voiceTranscription, ...shared } = patch;
      if (voiceTranscription?.model !== undefined)
        editor.chooseModel(Purpose.Voice, voiceTranscription.model);
      Object.assign(settings.voiceTranscription, voiceTranscription);
      Object.assign(settings, shared);
    } else void editor.updateQuickSettings(patch, "voice-transcription");
  }
  const update = (patch: Partial<Settings["voiceTranscription"]>) =>
    save({ voiceTranscription: patch });
  function test() {
    void editor.testAppliedConnection(Purpose.Voice);
  }
  function setRealtime(realtime: boolean) {
    if (busy || (realtime && !realtimeAvailable)) return;
    save(liveDictationPatch(realtime));
  }
</script>

<div
  class={[draft
    ? "settings-stack"
    : sidebar
      ? "flex min-w-0 flex-col gap-3"
      : "space-y-4", { "voice-sidebar": sidebar }]}
>
  {#if !draft && !setup && !(managed && runtime)}<ModelSelectionSummary
      {settings}
      purpose={Purpose.Voice}
      {runtime}
      {draft}
    />{/if}
  {#if !draft}
    {#if !setup && !sidebar}<h3 class="text-[13px] font-semibold">
        Transcription
      </h3>{/if}
    <div class="space-y-1.5">
      <label for={controlID("voice-connection")} class="content-value"
        >Runs on</label
      >
      <div class="flex gap-2">
        <ConnectionSelect
          id={controlID("voice-connection")}
          catalog={settings.savedConnections}
          runtimeInstances={runtime?.instances}
          purpose={Purpose.Voice}
          compact={sidebar}
          disabled={busy || testing}
          onChange={(change) =>
            busy || testing
              ? Promise.resolve(false)
              : editor.changeConnection(change)}
          onAdd={() => onAddConnection(Purpose.Voice)}
        />
      </div>
    </div>
    {#if managed && runtime}
      <ManagedRuntimeControls
        workBusy={runtimeWorkBusy}
        {instanceID}
        {runtime}
        disabled={disabled ||
          editor.saving ||
          editor.quickSettingsPending.length > 0}
        onManage={onManageRuntime}
      />
    {/if}
  {/if}
  {#if draft}
    <SettingsCard>
      {#if managed && runtime}<ManagedRuntimeControls
          workBusy={runtimeWorkBusy}
          {runtime}
          {instanceID}
          {disabled}
          onManage={onManageRuntime}
        />{:else if !managed}{@render modelControls()}{/if}
      {@render recognitionControls()}
    </SettingsCard>
  {:else if !managed}
    {@render modelControls()}
  {/if}
  {#if setup}
    <SettingsDisclosure
      title="Transcription options"
      description="Language, realtime, and recognition hints"
    >
      {@render optionalControls()}
    </SettingsDisclosure>
  {:else if sidebar}
    {@render recognitionControls()}
    {#if onOpenAdvanced}<SidebarSettingsLink
        label="More transcription options"
        onclick={onOpenAdvanced}
      />{/if}
  {:else if draft}{@render finishingControls()}{:else}{@render optionalControls()}{/if}
  {#if !draft}<QuickSaveStatus
      quiet={sidebar}
      fields={["voice-transcription"]}
      pending={editor.quickSettingsPending}
      saved={editor.quickSettingsSaved}
      failed={editor.quickSettingsFailed}
    />{/if}
</div>

{#snippet modelControls()}
  <RuntimeModelPicker
    {sidebar}
    id={controlID("voice-model")}
    value={cfg.model}
    compact={!draft}
    immediate={!draft}
    showProfileName={false}
    models={availableModels}
    savedModels={rememberedModels(settings, Purpose.Voice).map((m) => m.model)}
    draftModels={draft ? editor.modelDraftIDs(Purpose.Voice) : []}
    serverLoaded={!!serverLoaded}
    disabled={busy || !connectionID}
    busy={testing}
    onChoose={chooseModel}
    onDiscover={test}
    onEnter={() => {
      void editor.ensureConnectionMetadata(Purpose.Voice, true);
    }}
    metadataStatus={editor.connectionMetadataStatus(Purpose.Voice)}
    onForget={draft
      ? () => {
          void editor.forgetModel(Purpose.Voice);
        }
      : undefined}
  />
  {#if !sidebar}<ModelProfilePicker
      id={controlID("voice-profile")}
      value={cfg.modelProfile}
      profiles={settings.modelProfiles.voiceTranscription ?? []}
      disabled={busy}
      compact={!draft}
      onChange={chooseProfile}
    />{/if}
{/snippet}

{#snippet optionalControls()}
  {@render recognitionControls()}
  {@render finishingControls()}
{/snippet}

{#snippet recognitionControls()}
  {#if profileNotice}<p
      class="form-note"
      role="status"
    >
      {profileNotice}
    </p>{/if}
  {#if !sidebar || realtimeAvailable || cfg.realtime}
    <div class="form-row" data-shape="inline">
      <div class="form-caption min-w-0">
        <label for={controlID("voice-realtime")} class="form-label"
          >Live dictation</label
        >
        {#if !sidebar}<p class="form-help">{liveOnly
              ? "Always on for this model."
              : !cfg.realtime && !realtimeAvailable
                ? liveDictationBlocked(settings)
              : "See and type your words while you are still speaking."}</p>{/if}
      </div>
      <div class="form-control">
        <Switch
          id={controlID("voice-realtime")}
          bind:checked={() => cfg.realtime, setRealtime}
          disabled={busy ||
            (liveOnly && cfg.realtime) ||
            (!cfg.realtime && !realtimeAvailable) ||
            (!managed && !cfg.realtime && (!connectionID || !cfg.model))}
        />
      </div>
      {#if cfg.realtime && !sidebar}
        <LiveDictationSummary
          {settings}
          disabled={busy}
          onShowOnOverlay={() => update({ captions: true })}
          {onOpenDelivery}
          {onOpenOverlay}
        />
      {/if}
    </div>
  {/if}
  {#if cfg.realtime && cfg.modelProfile === ID.Qwen3ASR}
    <p class="form-note">
      {#if sidebar}Language is detected automatically in live dictation.
      {:else}Qwen realtime uses automatic language detection. Language, context,
        vocabulary, and temperature hints apply only with live dictation off.{/if}
    </p>
  {/if}
  {#if (profile?.capabilities.languageHint || profile?.languages?.length) && (!cfg.realtime || profile?.realtimeLanguageHint)}
    <div class="form-row" data-shape="field">
      <div class="form-caption min-w-0">
        <label for={controlID("voice-language")} class="form-label"
          >Spoken language</label
        >
      </div>
      <div class="form-control">
        <div class="min-w-0 flex-1">
          <LanguagePicker
            id={controlID("voice-language")}
            immediate={!draft}
            restricted={!!profile.languages?.length}
            languages={profile.languages?.length
              ? profile.languages
              : (settings.transcriptionLanguages ?? [])}
            disabled={busy}
            bind:value={() => cfg.language, (language) => update({ language })}
          />
        </div>
      </div>
    </div>
  {/if}
  {#if !sidebar && !cfg.realtime && profile?.capabilities.transcriptionPrompt}
    <div class="form-row" data-shape="stacked">
      <div class="form-caption min-w-0">
        <label for={controlID("voice-prompt")} class="form-label"
          >Context hint</label
        >
        <p class="form-help">
          Subject matter or wording to expect. Leave blank to omit.
        </p>
      </div>
      <Textarea
        id={controlID("voice-prompt")}
        rows={2}
        maxlength={8192}
        disabled={busy}
        value={cfg.transcriptionOptions.prompt}
        onchange={(event) =>
          update({
            transcriptionOptions: {
              ...cfg.transcriptionOptions,
              prompt: event.currentTarget.value,
            },
          })}
      />
    </div>
  {/if}
{/snippet}

{#snippet finishingControls()}
  {#if !sidebar && profile?.capabilities.nemoTranscriptionControls}
    <NeMoTranscriptionControls
      options={cfg.transcriptionOptions.nemo}
      realtime={cfg.realtime}
      {managed}
      disabled={busy}
      onChange={(nemo) =>
        update({ transcriptionOptions: { ...cfg.transcriptionOptions, nemo } })}
    />
  {/if}
  {#if !liveOnly}<VocabularyLink {settings} voice />{/if}
  {#if draft && !cfg.realtime}
    <SettingsDisclosure
      title="Request settings"
      description="Timeout and supported temperature controls"
    >
      {@render requestControls()}
    </SettingsDisclosure>
  {:else}
    {@render requestControls()}
  {/if}
  {#if cfg.realtime}
    <p class="form-note">
      Microphone audio is sent while you record.
      {#if liveOnly}Silence trimming, checkpoints, automatic stop, and vocabulary
        do not apply to this model.{:else}Silence trimming, checkpoints, and
        automatic stop apply only with live dictation off.{/if}
      {#if maxLiveMinutes}A recording stops after {maxLiveMinutes} minutes.{/if}
    </p>
  {/if}
{/snippet}

{#snippet requestControls()}
  {#if !cfg.realtime && profile?.capabilities.transcriptionTemperature}
    <div class="form-row" data-shape="inline">
      <div class="form-caption min-w-0">
        <label for={controlID("voice-temperature-override")} class="form-label"
          >Override temperature</label
        >
        <p class="form-help">Off uses the server default.</p>
      </div>
      <div class="form-control">
        {#if cfg.transcriptionOptions.temperatureOverride}<Input
            aria-label="Temperature"
            type="number"
            min="0"
            max="1"
            step="0.1"
            disabled={busy}
            value={cfg.transcriptionOptions.temperature}
            onchange={(event) =>
              update({
                transcriptionOptions: {
                  ...cfg.transcriptionOptions,
                  temperature: event.currentTarget.valueAsNumber,
                },
              })}
          />{/if}
        <Switch
          id={controlID("voice-temperature-override")}
          checked={cfg.transcriptionOptions.temperatureOverride}
          disabled={busy}
          onCheckedChange={(temperatureOverride) =>
            update({
              transcriptionOptions: {
                ...cfg.transcriptionOptions,
                temperatureOverride,
              },
            })}
        />
      </div>
    </div>
  {/if}
  {#if draft && !cfg.realtime}
    <div class="form-row" data-shape="inline">
      <div class="form-caption min-w-0">
        <label for={controlID("voice-timeout")} class="form-label"
          >Request timeout</label
        >
        <p class="form-help">
          Longest wait for each completed recording or checkpoint.
        </p>
      </div>
      <div class="form-control">
        <Input
          id={controlID("voice-timeout")}
          type="number"
          min="10"
          max="3600"
          step="10"
          disabled={busy}
          value={cfg.timeoutSeconds}
          onchange={(event) =>
            update({ timeoutSeconds: event.currentTarget.valueAsNumber })}
        />
        <span class="form-value">seconds</span>
      </div>
    </div>
  {/if}
{/snippet}
