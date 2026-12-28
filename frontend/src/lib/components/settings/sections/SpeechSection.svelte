<script lang="ts">
  import type { ManagedRuntimeState } from "$lib/stores/managed-runtime.svelte";
  import { ID } from "$bindings/modelprofile";
  import SpeechModelControls from "../SpeechModelControls.svelte";
  import type { VoicesResult } from "$bindings/inference";
  import ModelProfilePicker from "$lib/components/settings/ModelProfilePicker.svelte";
  import SettingsCard from "$lib/components/settings/SettingsCard.svelte";
  import SettingRow from "$lib/components/settings/SettingRow.svelte";
  import ValueRow from "$lib/components/settings/ValueRow.svelte";
  import ValueInput from "$lib/components/settings/ValueInput.svelte";
  import { Switch } from "$lib/components/ui/switch";
  import { Button } from "$lib/components/ui/button";
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import SquareIcon from "@lucide/svelte/icons/square";
  import Volume2Icon from "@lucide/svelte/icons/volume-2";
  import {
    TTSPhase,
    TTSSource,
    type Settings,
    type ConnectionResult,
    type TTSStatus,
  } from "$lib/state";
  import RequestSettings from "$lib/components/settings/RequestSettings.svelte";
  let {
    settings = $bindable(),
    runtime,
    onManageRuntime,
    status,
    busy = false,
    connection,
    connectionBusy = false,
    canPreview = true,
    draftModels = [],
    onEnter,
    metadataStatus = "idle",
    onChooseModel,
    onForgetModel,
    connectionStale = false,
    onTestConnection,
    voices = null,
    voicesBusy = false,
    onDiscoverVoices,
    onPreview,
    onStop,
    onClear,
  }: {
    settings: Settings;
    runtime?: ManagedRuntimeState;
    onManageRuntime?: () => void;
    status: TTSStatus;
    busy?: boolean;
    connection: ConnectionResult | null;
    connectionBusy?: boolean;
    canPreview?: boolean;
    draftModels?: string[];
    onEnter?: () => void;
    metadataStatus?: "idle" | "loading" | "ready" | "empty" | "failed";
    onChooseModel: (model: string) => boolean;
    onForgetModel: () => void;
    connectionStale?: boolean;
    onTestConnection: () => void;
    voices?: VoicesResult | null;
    voicesBusy?: boolean;
    onDiscoverVoices: () => void;
    onPreview: () => void;
    onStop: () => void;
    onClear: () => void;
  } = $props();
  const speech = $derived(settings.textToSpeech);
  const previewing = $derived(
    status.source === TTSSource.SourcePreview &&
      [TTSPhase.Generating, TTSPhase.Playing, TTSPhase.Paused].includes(
        status.phase,
      ),
  );
  /** A preview of the old choice must not play as if it were the new one. */
  function forgetPreview() {
    if (previewing) onStop();
    else if (status.source === TTSSource.SourcePreview && status.canClear)
      onClear();
  }
  $effect(() => {
    if (settings.textToSpeech.enabled && settings.textToSpeech.speed === 0)
      settings.textToSpeech.speed = 1;
  });
</script>

<div class="settings-stack">
  <SettingsCard>
    <SettingRow
      title="Text to speech"
      controlID="tts-enabled"
      description="Read out text you write, or your transcripts."
      >{#snippet control()}<Switch
          id="tts-enabled"
          bind:checked={settings.textToSpeech.enabled}
          aria-label="Enable text to speech"
        />{/snippet}</SettingRow
    >
    <SpeechModelControls
      {settings}
      {runtime}
      {onManageRuntime}
      {draftModels}
      {voices}
      {voicesBusy}
      {busy}
      models={connection?.modelIDs ?? []}
      modelsBusy={connectionBusy}
      {onEnter}
      {metadataStatus}
      {onChooseModel}
      {onForgetModel}
      onDiscoverModels={onTestConnection}
      {onDiscoverVoices}
      onOptions={(options) => {
        settings.textToSpeech.options = options;
        forgetPreview();
        return true;
      }}
      onVoice={(voice) => {
        settings.textToSpeech.voice = voice;
        forgetPreview();
        return true;
      }}
      onSpeed={(speed) => {
        settings.textToSpeech.speed = speed;
        forgetPreview();
        return true;
      }}
    >
      {#snippet voiceActions()}
        <!-- One button of one width: the picker beside it never moves. Saving
             and clearing the audio stay with the playback bar. -->
        <Button
          variant="outline"
          size="sm"
          class="w-24 shrink-0"
          disabled={!previewing &&
            (busy || !canPreview || !settings.textToSpeech.enabled)}
          title={previewing ? undefined : "Hear this voice before saving it"}
          onclick={previewing ? onStop : onPreview}
        >
          {#if status.phase === TTSPhase.Generating && previewing}<LoaderCircleIcon
              data-icon="inline-start"
              class="animate-spin motion-reduce:animate-none"
            />{:else if previewing}<SquareIcon
              data-icon="inline-start"
            />{:else}<Volume2Icon data-icon="inline-start" />{/if}
          {previewing ? "Stop" : "Preview"}
        </Button>
      {/snippet}
      {#snippet modelDetails()}
        <ModelProfilePicker
          id="speech-model-profile"
          value={speech.modelProfile}
          profiles={settings.modelProfiles.speech ?? []}
          onChange={(id) => {
            settings.textToSpeech.modelProfile = id;
            settings.textToSpeech.options = { language: "", instructions: "" };
            if (id === ID.Qwen3TTS) settings.textToSpeech.voice = "ryan";
            if (
              id === ID.MagpieTTS &&
              !settings.modelProfiles.speech
                ?.find((p) => p.id === id)
                ?.voices?.includes(settings.textToSpeech.voice)
            )
              settings.textToSpeech.voice = "default";
          }}
        />
      {/snippet}
    </SpeechModelControls>
  </SettingsCard>

  <RequestSettings
    {connection}
    stale={connectionStale}
    busy={connectionBusy}
    onCheck={onTestConnection}
  >
    <ValueRow
      id="tts-timeout"
      label="Generation timeout"
      hint="Maximum time to wait for the endpoint to produce playable speech."
    >
      {#snippet control()}
        <ValueInput
          id="tts-timeout"
          type="number"
          min={10}
          max={3600}
          step={10}
          bind:value={settings.textToSpeech.timeoutSeconds}
        />
      {/snippet}
      {#snippet action()}seconds{/snippet}
    </ValueRow>
    <p class="form-note">
      Generated audio stays in memory unless you choose Save. Clear, new speech,
      recording, or quitting releases it. Freehand requests WAV · PCM16 audio
      for native playback. Speech input is limited to 4,096 characters and
      generated audio to 32 MiB. Connection checks stop after 15 seconds.
    </p>
  </RequestSettings>
</div>
