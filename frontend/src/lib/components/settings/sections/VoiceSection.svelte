<script lang="ts">
  import {
    liveDictationBlocked,
    liveDictationPatch,
  } from "$lib/utils/liveDictation";
  import LiveDictationSummary from "../LiveDictationSummary.svelte";
  import NeMoTranscriptionControls from "../NeMoTranscriptionControls.svelte";
  import SettingsCard from "../SettingsCard.svelte";
  import RequestSettings from "../RequestSettings.svelte";
  import SettingRow from "../SettingRow.svelte";
  import ValueRow from "../ValueRow.svelte";
  import ValueInput from "../ValueInput.svelte";
  import TaskModel from "../TaskModel.svelte";
  import ModelProfilePicker from "../ModelProfilePicker.svelte";
  import { ID } from "$bindings/modelprofile";
  import LanguagePicker from "$lib/components/settings/LanguagePicker.svelte";
  import { voiceRealtime } from "$lib/utils/modelSettings";
  import { Purpose } from "$bindings/savedconnection";
  import type { Settings } from "$lib/state";
  import type { SettingsEditor } from "$lib/stores/editor.svelte";
  import { Switch } from "$lib/components/ui/switch";
  import { Input } from "$lib/components/ui/input";
  import { Textarea } from "$lib/components/ui/textarea";
  import type { ManagedRuntimeState } from "$lib/stores/managed-runtime.svelte";

  let {
    editor,
    disabled,
    onOpenDelivery,
    onOpenOverlay,
    runtime,
    onManageRuntime,
  }: {
    editor: SettingsEditor;
    disabled: boolean;
    onOpenDelivery: () => void;
    onOpenOverlay: () => void;
    runtime: ManagedRuntimeState;
    onManageRuntime: () => void;
  } = $props();
  const settings = $derived(editor.draft!);
  const cfg = $derived(settings.voiceTranscription);
  const instanceID = $derived(cfg.managedInstanceID ?? "");
  const managed = $derived(!!instanceID);
  const row = $derived(runtime.statusFor(instanceID));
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
    if (realtime && !cfg.realtime) applyLive(true);
    update({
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
    });
  }
  const busy = $derived(disabled || (managed && runtime.isBusy(instanceID)));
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
  function update(patch: Partial<Settings["voiceTranscription"]>) {
    if (!busy) Object.assign(settings.voiceTranscription, patch);
  }
  function applyLive(realtime: boolean) {
    const { liveInsert, voiceTranscription } = liveDictationPatch(realtime);
    if (liveInsert !== undefined) settings.liveInsert = liveInsert;
    update(voiceTranscription);
  }
  function setRealtime(realtime: boolean) {
    if (busy || (realtime && !realtimeAvailable)) return;
    applyLive(realtime);
  }
</script>

<div class="settings-stack">
  <SettingsCard>
    <TaskModel
      id="voice-model"
      {editor}
      purpose={Purpose.Voice}
      {runtime}
      {onManageRuntime}
      serverLoaded={!!serverLoaded}
      {disabled}
    >
      <ModelProfilePicker
        id="voice-profile"
        value={cfg.modelProfile}
        profiles={settings.modelProfiles.voiceTranscription ?? []}
        disabled={busy}
        onChange={chooseProfile}
      />
    </TaskModel>
    {#if profileNotice}<p class="form-note" role="status">
        {profileNotice}
      </p>{/if}
    <div class="form-row" data-shape="inline">
      <div class="form-caption min-w-0">
        <label for="voice-realtime" class="form-label">Live dictation</label>
        <p class="form-help">
          {liveOnly
            ? "Always on for this model."
            : !cfg.realtime && !realtimeAvailable
              ? liveDictationBlocked(settings)
              : "See and type your words while you are still speaking."}
        </p>
      </div>
      <div class="form-control">
        <Switch
          id="voice-realtime"
          bind:checked={() => cfg.realtime, setRealtime}
          disabled={busy ||
            (liveOnly && cfg.realtime) ||
            (!cfg.realtime && !realtimeAvailable) ||
            (!managed && !cfg.realtime && !cfg.model)}
        />
      </div>
      {#if cfg.realtime}
        <LiveDictationSummary
          {settings}
          disabled={busy}
          onShowOnOverlay={() => update({ captions: true })}
          {onOpenDelivery}
          {onOpenOverlay}
        />
      {/if}
    </div>
    {#if cfg.realtime && cfg.modelProfile === ID.Qwen3ASR}
      <p class="form-note">
        Live, Qwen always detects the language itself. A language, a context
        hint, vocabulary and temperature work only with live dictation off.
      </p>
    {/if}
    {#if (profile?.capabilities.languageHint || profile?.languages?.length) && (!cfg.realtime || profile?.realtimeLanguageHint)}
      <ValueRow id="voice-language" label="Spoken language">
        {#snippet control()}
          <LanguagePicker
            id="voice-language"
            restricted={!!profile.languages?.length}
            languages={profile.languages?.length
              ? profile.languages
              : (settings.transcriptionLanguages ?? [])}
            disabled={busy}
            bind:value={() => cfg.language, (language) => update({ language })}
          />
        {/snippet}
      </ValueRow>
    {/if}
    {#if !cfg.realtime && profile?.capabilities.transcriptionPrompt}
      <div class="form-row" data-shape="stacked">
        <div class="form-caption min-w-0">
          <label for="voice-prompt" class="form-label">Context hint</label>
          <p class="form-help">
            Subject matter or wording to expect. Leave blank to omit.
          </p>
        </div>
        <Textarea
          id="voice-prompt"
          rows={2}
          maxlength={8192}
          disabled={busy}
          bind:value={cfg.transcriptionOptions.prompt}
        />
      </div>
    {/if}
  </SettingsCard>
  {#if profile?.capabilities.nemoTranscriptionControls}
    <NeMoTranscriptionControls
      options={cfg.transcriptionOptions.nemo}
      realtime={cfg.realtime}
      {managed}
      disabled={busy}
      onChange={(nemo) =>
        update({ transcriptionOptions: { ...cfg.transcriptionOptions, nemo } })}
    />
  {/if}
  {#if cfg.realtime}
    <p class="form-note">
      Microphone audio is sent while you record.
      {#if liveOnly}Silence trimming, checkpoints, automatic stop, and
        vocabulary do not apply to this model.{:else}Silence trimming,
        checkpoints, and automatic stop apply only with live dictation off.{/if}
      {#if maxLiveMinutes}A recording stops after {maxLiveMinutes} minutes.{/if}
    </p>
  {/if}
  <RequestSettings {editor} purpose={Purpose.Voice}>
    {#if !cfg.realtime}
      {#if profile?.capabilities.transcriptionTemperature}
        <SettingRow
          title="Override temperature"
          controlID="voice-temperature-override"
          description="Off uses the server default."
        >
          {#snippet control()}
            {#if cfg.transcriptionOptions.temperatureOverride}<Input
                aria-label="Temperature"
                type="number"
                min="0"
                max="1"
                step="0.1"
                disabled={busy}
                bind:value={cfg.transcriptionOptions.temperature}
              />{/if}
            <Switch
              id="voice-temperature-override"
              bind:checked={cfg.transcriptionOptions.temperatureOverride}
              disabled={busy}
            />
          {/snippet}
        </SettingRow>
      {/if}
      <ValueRow
        id="voice-timeout"
        label="Request timeout"
        hint="Longest wait for each completed recording or checkpoint."
      >
        {#snippet control()}
          <ValueInput
            id="voice-timeout"
            type="number"
            min={10}
            max={3600}
            step={10}
            disabled={busy}
            bind:value={cfg.timeoutSeconds}
          />
        {/snippet}
        {#snippet action()}seconds{/snippet}
      </ValueRow>
    {/if}
  </RequestSettings>
</div>
