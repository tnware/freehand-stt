<script lang="ts">
  import ButtonIcon from "$lib/components/ui/button/ButtonIcon.svelte";
  import SquareIcon from "@lucide/svelte/icons/square";
  import XIcon from "@lucide/svelte/icons/x";

  import PlayIcon from "@lucide/svelte/icons/play";
  import MicIcon from "@lucide/svelte/icons/mic";
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import { Button } from "$lib/components/ui/button";
  import FeedbackDetails from "$lib/components/common/FeedbackDetails.svelte";
  import ShortcutKeys from "$lib/components/common/ShortcutKeys.svelte";
  import Waveform from "./Waveform.svelte";
  import WorkflowSettingsButton from "./WorkflowSettingsButton.svelte";
  import { levels } from "$lib/stores/levels.svelte";
  import { CaptureClock } from "$lib/utils/captureClock.svelte";
  import type { VoiceCaptureAvailability } from "$lib/utils/voiceCaptureAvailability";
  import {
    canToggleRecording,
    isCopyRequired,
    isDeliveryProblem,
    isFailure,
  } from "$lib/utils/status";
  import {
    AutoStopState,
    RecordingMode,
    SegmentPhase,
    State,
    VADState,
    type Status,
  } from "$lib/state";

  let {
    status,
    now,
    busy = false,
    availability,
    onCheckConnection,
    onStartRuntime,
    connectionCheckDisabled = false,
    microphone = "System default",
    toggleShortcut = "",
    onToggle,
    onCancel,
    onOpenSettings,
    onOpenOptions,
    optionsDisabled = false,
    showSettings = true,
    stage = false,
  }: {
    status: Status;
    now: number;
    busy?: boolean;
    availability?: VoiceCaptureAvailability;
    onCheckConnection?: () => Promise<void>;
    onStartRuntime?: () => void;
    connectionCheckDisabled?: boolean;
    microphone?: string;
    toggleShortcut?: string;
    onToggle: () => Promise<void>;
    onCancel: () => Promise<void>;
    onOpenSettings: () => void;
    onOpenOptions: () => void;
    optionsDisabled?: boolean;
    showSettings?: boolean;
    /** Fill the page as its one focal area while there is no transcript. */
    stage?: boolean;
  } = $props();

  let pending = $state(false);
  const recording = $derived(status.state === State.Recording);
  const failed = $derived(isFailure(status));
  const recovery = $derived(isCopyRequired(status));
  const inactive = $derived(
    status.state === State.Idle || status.state === State.Failed,
  );
  const captureClock = new CaptureClock();
  $effect(() => captureClock.update(status, now));
  const clock = $derived(
    `${String(Math.floor(captureClock.seconds / 60)).padStart(2, "0")}:${String(captureClock.seconds % 60).padStart(2, "0")}`,
  );
  const label = $derived.by(() => {
    if (recording)
      return status.recordingMode === RecordingMode.RecordingHold
        ? "Recording · release shortcut to finish"
        : "Recording";
    if (status.state === State.Transcribing) return "Transcribing audio";
    if (status.state === State.PostProcessing) return "Cleaning up transcript";
    if (status.state === State.Ready) return "Checking insertion target";
    if (status.state === State.Cancelling) return "Cancelling dictation";
    if (recovery) return "Ready to copy";
    if (failed)
      return status.startRejected
        ? "Recording could not start"
        : "Dictation could not be completed";
    return availability?.label || "Ready to dictate";
  });
  const checkpoint = $derived(
    status.segmentNumber &&
      status.segmentPhase === SegmentPhase.SegmentTranscribing
      ? `Transcribing segment ${status.segmentNumber}`
      : status.segmentNumber &&
          status.segmentPhase === SegmentPhase.SegmentCompleted
        ? `Segment ${status.segmentNumber} transcribed`
        : "",
  );
  async function run(action: () => Promise<void>) {
    if (pending) return;
    pending = true;
    try {
      await action();
    } finally {
      pending = false;
    }
  }
</script>

<section
  class="transport @container"
  data-stage={stage ? "" : undefined}
  data-state={recording ? "recording" : inactive ? "idle" : "working"}
  aria-label="Voice capture"
>
  <div class="transport-row">
    <div class="transport-status">
      <p
        class={["transport-label", { "text-destructive": failed, "text-warning": isDeliveryProblem(status) || (inactive && availability?.attention) }]}
        role="status"
        aria-label="Voice capture status"
      >
        {#if inactive && availability?.busy}
          <LoaderCircleIcon
            class="content-section-icon animate-spin motion-reduce:animate-none"
            aria-hidden="true"
          />
        {:else}
          <MicIcon class="content-section-icon" aria-hidden="true" />
        {/if}
        {label}
      </p>
      <div class="transport-meta">
        {#if recording || captureClock.seconds > 0}<span
            class="transport-clock"
            aria-label="Capture duration">{clock}</span
          >{/if}
        {#if recording && status.autoStopState === AutoStopState.AutoStopCountdown}
          <span>Silence detected. Speak again to keep recording.</span>
        {:else if recording && checkpoint}<span>{checkpoint}</span>
        {:else if recording}<span
            >{status.vadState === VADState.VADSilence
              ? "Waiting for speech"
              : "Listening"}</span
          >
        {:else if inactive}
          {#if (failed || recovery) && availability?.label}<span
              >{availability.label}</span
            >{/if}
          {#if availability?.detail && (availability.attention || availability.blocked || availability.busy || availability.action)}<span class="min-w-0 break-words"
              >{availability.detail}</span
            >{/if}
          {#if !availability?.blocked && toggleShortcut}
            <ShortcutKeys
              value={toggleShortcut}
              label="Toggle recording shortcut"
            />
            <span>from any app</span>
          {/if}
          {#if availability?.action === "check" && onCheckConnection}<button
              type="button"
              class="text-accent-text hover:underline disabled:opacity-50"
              disabled={connectionCheckDisabled || availability.busy}
              onclick={onCheckConnection}>Check connection</button
            >{:else if availability?.action === "runtime"}<button
              type="button"
              class="text-accent-text hover:underline"
              onclick={onOpenSettings}>Open Local models</button
            >{:else if availability?.action === "start" && onStartRuntime}<Button
              size="sm"
              onclick={onStartRuntime}><PlayIcon />Start it</Button
            >{/if}
        {/if}
      </div>
    </div>
    <div class="transport-actions">
      {#if showSettings}<WorkflowSettingsButton
          label="Transcription settings"
          disabled={optionsDisabled}
          onclick={onOpenOptions}
        />{/if}
      {#if failed}<FeedbackDetails
          title={label}
          label="Dictation error details"
          message={status.message || "The recording could not be transcribed."}
          actionLabel="Transcription settings"
          onAction={onOpenSettings}
        />{/if}
      {#if status.canCancel}
        <Button
          variant="outline"
          size="sm"
          aria-busy={pending || status.state === State.Cancelling}
          disabled={pending || status.state === State.Cancelling}
          onclick={() => run(onCancel)}
          ><ButtonIcon
            icon={XIcon}
            busy={pending || status.state === State.Cancelling}
          />{status.state === State.Cancelling
            ? "Cancelling…"
            : "Cancel"}</Button
        >
      {/if}
      {#if recording || status.state === State.Idle || status.state === State.Failed}
        <Button
          size="sm"
          class="transport-primary"
          aria-busy={pending}
          disabled={pending ||
            !canToggleRecording(
              status,
              !recording && (busy || !!availability?.blocked),
            )}
          onclick={() => run(onToggle)}
          aria-label={recording ? "Stop recording" : "Start recording"}
          ><ButtonIcon
            icon={recording ? SquareIcon : MicIcon}
            busy={pending}
          />{recording
            ? "Stop recording"
            : failed || recovery
              ? "Record again"
              : "Record"}</Button
        >
      {/if}
    </div>
  </div>
  {#if recording}<div class="transport-wave">
      <div class="min-w-0 flex-1">
        <Waveform
          active
          quiet={status.vadState === VADState.VADSilence}
          history={levels.history}
        />
      </div>
      <span class="content-meta max-w-[40%] truncate" title={microphone}
        >{microphone}</span
      >
    </div>{/if}
</section>
