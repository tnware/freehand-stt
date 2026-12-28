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
  import { CaptureClock, clockLabel } from "$lib/utils/captureClock.svelte";
  import { explainFailure } from "$lib/utils/failure";
  import type { VoiceCaptureAvailability } from "$lib/utils/voiceCaptureAvailability";
  import {
    canToggleRecording,
    emptyOutcomeNote,
    isCopyRequired,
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
  import { Outcome } from "$bindings/dictation";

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
    maxSeconds = 0,
    onToggle,
    onCancel,
    onOpenSettings,
    onOpenOptions,
    onOpenMicrophone = onOpenSettings,
    onOpenVocabulary = onOpenSettings,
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
    /** Recording stops by itself after this long. */
    maxSeconds?: number;
    onToggle: () => Promise<void>;
    onCancel: () => Promise<void>;
    onOpenSettings: () => void;
    onOpenOptions: () => void;
    onOpenMicrophone?: () => void;
    onOpenVocabulary?: () => void;
    optionsDisabled?: boolean;
    showSettings?: boolean;
    /** Fill the page as its one focal area while there is no transcript. */
    stage?: boolean;
  } = $props();

  let pending = $state(false);
  const recording = $derived(status.state === State.Recording);
  const failed = $derived(isFailure(status));
  const failure = $derived(
    explainFailure(status, "The recording could not be transcribed."),
  );
  /** Where the failure can be put right. */
  const fix = $derived(
    failure.cause === "microphone"
      ? { label: "Microphone settings", open: onOpenMicrophone }
      : failure.cause === "vocabulary"
        ? { label: "Open Vocabulary", open: onOpenVocabulary }
        : { label: "Transcription settings", open: onOpenSettings },
  );
  const note = $derived(emptyOutcomeNote(status));
  const inactive = $derived(
    status.state === State.Idle || status.state === State.Failed,
  );
  const working = $derived(!inactive && !recording);
  const captureClock = new CaptureClock();
  $effect(() => captureClock.update(status, now));
  const clock = $derived(clockLabel(captureClock.seconds));
  const label = $derived.by(() => {
    if (recording) return "Recording";
    if (status.state === State.Transcribing) return "Transcribing audio";
    if (status.state === State.PostProcessing) return "Cleaning up transcript";
    if (status.state === State.Ready) return "Checking insertion target";
    if (status.state === State.Cancelling) return "Cancelling dictation";
    // The transcript below says when it is waiting for Copy; this bar is
    // about the recorder, which is ready for the next one.
    if (failed)
      return status.startRejected
        ? "Recording could not start"
        : "Dictation could not be completed";
    return availability?.label || note || "Ready to dictate";
  });
  const checkpoint = $derived(
    status.segmentNumber &&
      status.segmentPhase === SegmentPhase.SegmentTranscribing
      ? `Transcribing part ${status.segmentNumber}`
      : status.segmentNumber &&
          status.segmentPhase === SegmentPhase.SegmentCompleted
        ? `Part ${status.segmentNumber} transcribed`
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
        class={["transport-label", { "text-destructive": failed, "text-warning": !failed && inactive && availability?.attention && !isCopyRequired(status) }]}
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
        {#if recording || (!inactive && captureClock.seconds > 0)}<span
            class="transport-clock"
            aria-label="Capture duration">{clock}</span
          >{#if recording && maxSeconds}<span
              title="The longest recording you allow, under Microphone"
              >of {clockLabel(maxSeconds)}</span
            >{/if}{/if}
        {#if recording && status.autoStopState === AutoStopState.AutoStopCountdown}
          <span>Silence detected. Speak again to keep recording.</span>
        {:else if recording && checkpoint}<span>{checkpoint}</span>
        {:else if recording}<span
            >{status.vadState === VADState.VADSilence
              ? "Waiting for speech"
              : status.recordingMode === RecordingMode.RecordingHold
                ? "Release the shortcut to finish"
                : "Listening"}</span
          >
        {:else if inactive}
          {#if failed}<span class="min-w-0 break-words text-secondary-foreground"
              >{failure.text}</span
            >{/if}
          {#if failed && availability?.label}<span>{availability.label}</span
            >{/if}
          {#if availability?.detail && (availability.attention || availability.blocked || availability.busy || availability.action)}<span
              class="min-w-0 break-words">{availability.detail}</span
            >{/if}
          {#if status.outcome === Outcome.NothingHeard && !availability?.blocked}<span
              class="min-w-0 break-words text-secondary-foreground"
              >Check the microphone and the spoken language.</span
            >{/if}
          {#if !failed && !availability?.blocked && toggleShortcut}
            <span class="inline-flex items-center gap-2"
              ><ShortcutKeys
                value={toggleShortcut}
                label="Toggle recording shortcut"
              /><span>to start and stop, from any app</span></span
            >
          {/if}
          {#if availability?.action === "check" && onCheckConnection}<button
              type="button"
              class="text-accent-text hover:underline disabled:opacity-50"
              disabled={connectionCheckDisabled || availability.busy}
              onclick={onCheckConnection}>Check server</button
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
    <!-- The stage always reserves this space, so starting, stopping and
         waiting never move the button. -->
    {#if recording || stage}<div class="transport-wave">
        {#if recording}
          <div class="min-w-0 flex-1">
            <Waveform
              quiet={status.vadState === VADState.VADSilence}
              history={levels.history}
            />
          </div>
          <span
            class="content-meta transport-microphone truncate"
            title={microphone}>{microphone}</span
          >
        {/if}
      </div>{/if}
    <div class="transport-actions">
      <div class="transport-secondary">
        {#if showSettings}<WorkflowSettingsButton
            label="Transcription settings"
            disabled={optionsDisabled}
            onclick={onOpenOptions}
          />{/if}
        {#if failed}
          {#if failure.detail}<FeedbackDetails
              title={label}
              label="Dictation error details"
              message={failure.detail}
              actionLabel={fix.label}
              onAction={fix.open}
            />{:else}<Button variant="ghost" size="sm" onclick={fix.open}
              >{fix.label}</Button
            >{/if}
        {/if}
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
      </div>
      <Button
        size="sm"
        class="transport-primary"
        aria-busy={pending || working}
        disabled={pending ||
          !canToggleRecording(
            status,
            !recording && (busy || !!availability?.blocked),
          )}
        onclick={() => run(onToggle)}
        ><ButtonIcon
          icon={recording ? SquareIcon : MicIcon}
          busy={pending || working}
        />{recording ? "Stop recording" : "Start recording"}</Button
      >
    </div>
  </div>
</section>
