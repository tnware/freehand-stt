<script lang="ts">
  import RefreshCwIcon from "@lucide/svelte/icons/refresh-cw";
  import TriangleAlertIcon from "@lucide/svelte/icons/triangle-alert";
  import { Button } from "$lib/components/ui/button";
  import * as Select from "$lib/components/ui/select";
  import * as Slider from "$lib/components/ui/slider";
  import { Switch } from "$lib/components/ui/switch";
  import SettingRow from "$lib/components/settings/SettingRow.svelte";
  import SettingsDisclosure from "../SettingsDisclosure.svelte";
  import SettingsCard from "$lib/components/settings/SettingsCard.svelte";
  import ValueInput from "$lib/components/settings/ValueInput.svelte";
  import ValueRow from "$lib/components/settings/ValueRow.svelte";
  import { VADMode } from "$lib/state";
  import { longestRecording, recordingLimit } from "$lib/utils/recordingLimit";
  import type { SettingsEditor } from "$lib/stores/editor.svelte";
  import {
    SYSTEM_DEFAULT_LABEL,
    SYSTEM_DEFAULT_MICROPHONE,
    microphoneLabel,
    microphoneMissing,
  } from "$lib/utils/microphone";

  let { editor }: { editor: SettingsEditor } = $props();
  const settings = $derived(editor.draft!);
  const devices = $derived(editor.devices);
  const microphoneChoice = $derived(editor.microphoneChoice);

  const VAD_MODES = [
    {
      value: VADMode.VADModeQuality,
      label: "Quality",
      description: "Keeps more quiet or distant speech.",
    },
    {
      value: VADMode.VADModeLowBitrate,
      label: "Low bitrate",
      description: "Tuned for compressed, phone-like audio.",
    },
    {
      value: VADMode.VADModeAggressive,
      label: "Aggressive",
      description: "Balanced default for everyday dictation.",
    },
    {
      value: VADMode.VADModeVeryAggressive,
      label: "Very aggressive",
      description: "Rejects the most noise; may miss soft speech.",
    },
  ] as const;

  const label = $derived(microphoneLabel(microphoneChoice, devices));
  const missing = $derived(microphoneMissing(microphoneChoice, devices));
  const none = $derived(
    editor.devicesListed && !editor.devicesBusy && devices.length === 0,
  );
  const vadMode = $derived(
    VAD_MODES.find((mode) => mode.value === settings.vadMode),
  );
  const maximumDuration = $derived(longestRecording(settings));

  function toggleVAD(enabled: boolean) {
    settings.vadEnabled = enabled;
    if (!enabled) {
      settings.silenceTrimming = false;
      settings.autoStopEnabled = false;
      toggleSilenceSplitting(false);
    }
  }

  function toggleSilenceTrimming(enabled: boolean) {
    if (enabled) settings.vadEnabled = true;
    settings.silenceTrimming = enabled;
  }

  function toggleAutoStop(enabled: boolean) {
    if (enabled) settings.vadEnabled = true;
    if (
      enabled &&
      settings.autoStopSilenceMilliseconds <
        settings.vadActivitySilenceMilliseconds
    ) {
      settings.autoStopSilenceMilliseconds =
        settings.vadActivitySilenceMilliseconds;
    }
    settings.autoStopEnabled = enabled;
  }

  function changeActivitySilence(value: number) {
    settings.vadActivitySilenceMilliseconds = value;
    if (
      settings.autoStopEnabled &&
      settings.autoStopSilenceMilliseconds < value
    ) {
      settings.autoStopSilenceMilliseconds = value;
    }
  }

  function toggleSilenceSplitting(enabled: boolean) {
    if (enabled) settings.vadEnabled = true;
    settings.silenceSplitting = enabled;
  }

  function chooseVADMode(value: string) {
    settings.vadMode = value as VADMode;
  }

  function seconds(milliseconds: number) {
    return `${(milliseconds / 1000).toFixed(2).replace(/\.?0+$/, "")} s`;
  }
</script>

<div class="settings-stack">
  <SettingsCard title="Recording">
    <ValueRow
      id="microphone-select"
      label="Microphone"
      hint={missing
        ? "This device is not connected right now. Reconnect it or choose System default; the saved choice is kept."
        : none
          ? "No microphone was found. Connect one, then refresh this list."
          : ""}
    >
      {#snippet control()}
        <Select.Root
          type="single"
          value={microphoneChoice}
          onValueChange={(choice) => editor.chooseMicrophone(choice)}
        >
          <Select.Trigger id="microphone-select" class="w-full">
            <span class="flex min-w-0 items-center gap-2">
              {#if missing}
                <TriangleAlertIcon
                  class="size-4 shrink-0 text-muted-foreground"
                />
              {/if}
              <span class="truncate">{label}</span>
            </span>
          </Select.Trigger>
          <Select.Content>
            <Select.Group>
              <Select.Item value={SYSTEM_DEFAULT_MICROPHONE}
                >{SYSTEM_DEFAULT_LABEL}</Select.Item
              >
              {#each devices as device (device.id)}
                <Select.Item value={device.id}>{device.name}</Select.Item>
              {/each}
            </Select.Group>
          </Select.Content>
        </Select.Root>
      {/snippet}
      {#snippet action()}
        <Button
          variant="ghost"
          size="icon-sm"
          disabled={editor.devicesBusy}
          aria-label="Refresh microphones"
          title="Refresh microphones"
          onclick={() => void editor.refreshDevices()}
        >
          <RefreshCwIcon class={editor.devicesBusy ? "animate-spin" : ""} />
        </Button>
      {/snippet}
    </ValueRow>
    <SettingRow
      controlID="max-duration"
      title="Maximum duration"
      description={maximumDuration > 262
        ? "Recording stops after this many seconds, up to 3,600 (one hour)."
        : "Recording stops after this many seconds. One request can hold 262. For longer recordings, use live dictation or turn on splitting below."}
    >
      {#snippet control()}
          <ValueInput
            id="max-duration"
            type="number"
            min="1"
            max={maximumDuration}
            class="w-20"
            bind:value={
              () => recordingLimit(settings),
              (seconds) =>
                (settings.maxDurationSeconds =
                  seconds > maximumDuration ? maximumDuration : seconds)
            }
          />
          <span class="form-value">seconds</span>
      {/snippet}
    </SettingRow>
  </SettingsCard>
  <SettingsCard title="Silence">
    {#if settings.voiceTranscription.realtime}
      <p class="form-note">
        Live dictation sends everything you say, so nothing here is used.
        Trimming, automatic stop and splitting come back when you turn live
        dictation off.
      </p>
    {:else}
    <SettingRow
      controlID="vad-enabled"
      title="Notice when I am speaking"
      description="Lets Freehand trim silence, stop by itself, or split long recordings. It listens on this computer only."
    >
      {#snippet control()}
        <Switch
          id="vad-enabled"
          checked={settings.vadEnabled}
          onCheckedChange={toggleVAD}
          aria-label="Notice when I am speaking"
        />
      {/snippet}
    </SettingRow>
    {#if settings.vadEnabled}
      <SettingRow
        controlID="silence-trimming"
        title="Trim silence"
        description="Remove quiet audio before the first phrase and after the last one."
      >
        {#snippet control()}
          <Switch
            id="silence-trimming"
            checked={settings.silenceTrimming}
            onCheckedChange={toggleSilenceTrimming}
            aria-label="Trim leading and trailing silence"
          />
        {/snippet}
      </SettingRow>
      <SettingRow
        controlID="automatic-stop"
        title="Stop after I finish speaking"
        description="Stop after speech followed by a pause. You can always stop manually."
      >
        {#snippet control()}
          <Switch
            id="automatic-stop"
            checked={settings.autoStopEnabled}
            onCheckedChange={toggleAutoStop}
            aria-label="Stop recording after speech ends"
          />
        {/snippet}
      </SettingRow>
      {#if settings.autoStopEnabled}
        <SettingRow
          title="Pause before stopping"
          description="Speaking again cancels the countdown."
        >
          {#snippet control()}
            {seconds(settings.autoStopSilenceMilliseconds)}
          {/snippet}
          <Slider.Root
            id="automatic-stop-silence"
            type="single"
            min={Math.max(500, settings.vadActivitySilenceMilliseconds)}
            max={10000}
            step={250}
            value={settings.autoStopSilenceMilliseconds}
            onValueChange={(value) =>
              (settings.autoStopSilenceMilliseconds = value)}
            aria-label="Pause before automatic stop"
          />
          <div class="form-scale">
            <span>0.5 s</span>
            <span>10 s</span>
          </div>
        </SettingRow>
      {/if}
      <SettingRow
        controlID="silence-splitting"
        title="Split long dictation on silence"
        description="Transcribe at natural pauses, then insert the complete text when you finish."
      >
        {#snippet control()}
          <Switch
            id="silence-splitting"
            checked={settings.silenceSplitting}
            onCheckedChange={toggleSilenceSplitting}
            aria-label="Split long dictation on silence"
          />
        {/snippet}
      </SettingRow>
    {/if}
    {/if}
  </SettingsCard>
  {#if settings.vadEnabled && !settings.voiceTranscription.realtime}
    <SettingsDisclosure
      title="Speech detection tuning"
      description="Sensitivity, silence padding and pause timing"
    >
      <SettingRow
        title="Detection mode"
        description={vadMode?.description ??
          "Choose how much background sound to reject."}
      >
        <Select.Root
          type="single"
          value={settings.vadMode}
          onValueChange={chooseVADMode}
        >
          <Select.Trigger class="w-full" aria-label="Detection mode"
            >{vadMode?.label ?? "Choose a mode"}</Select.Trigger
          >
          <Select.Content>
            {#each VAD_MODES as mode (mode.value)}
              <Select.Item value={mode.value} label={mode.label}
                >{mode.label}</Select.Item
              >
            {/each}
          </Select.Content>
        </Select.Root>
      </SettingRow>
      <SettingRow
        title="Silence indicator delay"
        description="Wait this long before the indicator shows silence. Longer delays reduce flicker."
      >
        {#snippet control()}
          {settings.vadActivitySilenceMilliseconds} ms
        {/snippet}
        <Slider.Root
          id="vad-activity-silence"
          type="single"
          min={100}
          max={1500}
          step={100}
          value={settings.vadActivitySilenceMilliseconds}
          onValueChange={changeActivitySilence}
          aria-label="Silence indicator delay"
        />
        <div class="form-scale">
          <span>Responsive</span>
          <span>Steady</span>
        </div>
      </SettingRow>
      {#if settings.silenceTrimming}
        <SettingRow
          title="Speech padding"
          description="Keep a little audio around each phrase to avoid clipping word edges."
        >
          {#snippet control()}
            {settings.speechPaddingMilliseconds} ms
          {/snippet}
          <Slider.Root
            id="speech-padding"
            type="single"
            min={0}
            max={1000}
            step={50}
            value={settings.speechPaddingMilliseconds}
            onValueChange={(value) =>
              (settings.speechPaddingMilliseconds = value)}
            aria-label="Speech padding"
          />
          <div class="form-scale">
            <span>Tighter</span>
            <span>More context</span>
          </div>
        </SettingRow>
      {/if}
      {#if settings.autoStopEnabled}
        <SettingRow
          title="Speech needed first"
          description="How long you must have spoken before a pause can stop the recording."
        >
          {#snippet control()}
            {settings.autoStopMinimumSpeechMilliseconds} ms
          {/snippet}
          <Slider.Root
            id="automatic-stop-minimum-speech"
            type="single"
            min={100}
            max={5000}
            step={100}
            value={settings.autoStopMinimumSpeechMilliseconds}
            onValueChange={(value) =>
              (settings.autoStopMinimumSpeechMilliseconds = value)}
            aria-label="Speech needed before stopping automatically"
          />
          <div class="form-scale">
            <span>100 ms</span>
            <span>5 s</span>
          </div>
        </SettingRow>
      {/if}
      {#if settings.silenceSplitting}
        <SettingRow
          title="Preferred segment length"
          description="Split at the next pause after this point, or at 240 seconds if no pause arrives."
        >
          {#snippet control()}
            {settings.segmentSeconds} s
          {/snippet}
          <Slider.Root
            id="segment-duration"
            type="single"
            min={15}
            max={180}
            step={15}
            value={settings.segmentSeconds}
            onValueChange={(value) => (settings.segmentSeconds = value)}
            aria-label="Preferred segment length"
          />
        </SettingRow>
        <SettingRow
          title="Pause required to split"
          description="Shorter pauses split the recording more often. This does not change when recording stops."
        >
          {#snippet control()}
            {settings.segmentSilenceMilliseconds} ms
          {/snippet}
          <Slider.Root
            id="segment-silence"
            type="single"
            min={200}
            max={3000}
            step={100}
            value={settings.segmentSilenceMilliseconds}
            onValueChange={(value) =>
              (settings.segmentSilenceMilliseconds = value)}
            aria-label="Pause required to split"
          />
        </SettingRow>
      {/if}
    </SettingsDisclosure>
    <p class="form-note">
      You can always stop manually. The maximum duration still applies.
    </p>
  {/if}
</div>
