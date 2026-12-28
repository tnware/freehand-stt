<script lang="ts">
  import { explainFailure } from "$lib/utils/failure";
  import FeedbackDetails from "$lib/components/common/FeedbackDetails.svelte";
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import PauseIcon from "@lucide/svelte/icons/pause";
  import PlayIcon from "@lucide/svelte/icons/play";
  import DownloadIcon from "@lucide/svelte/icons/download";
  import RotateCcwIcon from "@lucide/svelte/icons/rotate-ccw";
  import SquareIcon from "@lucide/svelte/icons/square";
  import Trash2Icon from "@lucide/svelte/icons/trash-2";
  import TooltipButton from "$lib/components/ui/button/TooltipButton.svelte";
  import { Slider } from "$lib/components/ui/slider";
  import type { SeekRequest } from "$bindings/tts";
  import {
    PlaybackSeek,
    playbackSteps,
    playbackSliderPosition,
  } from "$lib/utils/playbackSeek.svelte";
  import { Progress } from "$lib/components/ui/progress";
  import { TTSPhase, TTSSource, type TTSStatus } from "$lib/state";

  let {
    onSeek,
    seeking = false,
    saving = false,
    status,
    onPause,
    onResume,
    onRestart,
    onStop,
    onSave,
    onClear,
    onOpenSettings,
  }: {
    onSeek?: (request: SeekRequest) => Promise<void>;
    seeking?: boolean;
    saving?: boolean;
    status: TTSStatus;
    onPause: () => void;
    onResume: () => void;
    onRestart: () => void;
    onStop: () => void;
    onSave: () => void;
    onClear: () => void;
    onOpenSettings?: () => void;
  } = $props();

  const seek = new PlaybackSeek();
  const position = $derived(seek.position(status));
  const steps = $derived(playbackSteps(status.durationMilliseconds));
  const sliderPosition = $derived(
    playbackSliderPosition(position, status.durationMilliseconds),
  );
  const generating = $derived(status.phase === TTSPhase.Generating);
  const failed = $derived(status.phase === TTSPhase.Failed);
  const failure = $derived(
    explainFailure(status, "Speech could not be generated or played.")
      .text,
  );
  const percent = $derived(
    status.durationMilliseconds > 0
      ? Math.min(
          100,
          (status.positionMilliseconds / status.durationMilliseconds) * 100,
        )
      : 0,
  );
  const label = $derived(
    status.source === TTSSource.SourceCompose
      ? "Text to speech"
      : status.source === TTSSource.SourcePreview
        ? "Voice preview"
        : status.source === TTSSource.SourceFile
          ? "Audio file transcript"
          : status.source === TTSSource.SourceVoice
            ? "Voice transcript"
            : "Transcript playback",
  );
  const phaseLabel = $derived.by(() => {
    if (status.phase === TTSPhase.Generating) return "Creating audio";
    if (status.phase === TTSPhase.Paused) return "Paused";
    if (status.phase === TTSPhase.Completed) return "Complete";
    if (status.phase === TTSPhase.Failed) return "Failed";
    return "Playing";
  });
  const formatTime = (milliseconds: number): string => {
    const seconds = Math.max(0, Math.floor(milliseconds / 1000));
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  };
</script>

{#snippet timeline()}
  {#if status.canSeek && onSeek}
    {#key status.generation}
      <Slider
        type="single"
        value={sliderPosition}
        min={0}
        max={status.durationMilliseconds}
        step={steps}
        disabled={seeking || seek.pending}
        class="h-4 [&_[data-slot=slider-thumb]]:size-3 [&_[data-slot=slider-thumb]]:border-2 [&_[data-slot=slider-thumb]]:border-layer-fill [&_[data-slot=slider-thumb]]:bg-primary [&_[data-slot=slider-track]]:h-1"
        aria-label="Playback position"
        aria-valuetext={`${formatTime(position)} of ${formatTime(status.durationMilliseconds)}`}
        onValueChange={(value) => seek.change(status, value)}
        onValueCommit={() => void seek.commit(status, onSeek)}
      />
    {/key}
  {:else}
    <div class="flex h-4 items-center">
      <Progress
        value={percent}
        max={100}
        class="h-1"
        aria-label="Speech playback progress"
      />
    </div>
  {/if}
{/snippet}

<div
  class="flex h-11 shrink-0 items-center gap-2 border-t border-hairline bg-layer-fill px-3"
  aria-label="Speech playback"
  title={`${label} · ${phaseLabel}`}
>
  <span class="sr-only" role="status"
    >{saving ? "Saving generated speech" : `${label}, ${phaseLabel}`}</span
  >
  {#if generating}
    <span class="grid size-7 shrink-0 place-items-center" aria-hidden="true"
      ><LoaderCircleIcon
        class="size-4 animate-spin text-muted-foreground motion-reduce:animate-none"
      /></span
    >
  {:else if status.canPause}
    <TooltipButton size="icon-sm" label="Pause" onclick={onPause}
      ><PauseIcon /></TooltipButton
    >
  {:else if status.canResume}
    <TooltipButton size="icon-sm" label="Resume" onclick={onResume}
      ><PlayIcon /></TooltipButton
    >
  {:else if status.canRestart}
    <TooltipButton size="icon-sm" label="Play again" onclick={onRestart}
      ><PlayIcon /></TooltipButton
    >
  {/if}
  <div class="min-w-0 flex-1">
    {#if generating}
      <p class="truncate text-xs text-muted-foreground">
        Creating audio. It plays when it is ready.
      </p>
    {:else if failed}
      <p class="truncate text-xs text-destructive" role="alert">{failure}</p>
    {:else}
      {@render timeline()}
    {/if}
  </div>
  {#if failed}
    <FeedbackDetails
      title="Speech could not be completed"
      label="Speech error details"
      message={status.message || "Speech could not be generated or played."}
      actionLabel="Speech settings"
      onAction={onOpenSettings}
    />
  {:else if !generating}
    <span class="shrink-0 font-mono text-xs text-muted-foreground tabular-nums"
      >{formatTime(position)} / {formatTime(status.durationMilliseconds)}</span
    >
  {/if}
  {#if status.canRestart && (status.canPause || status.canResume)}
    <TooltipButton size="icon-sm" label="Start over" onclick={onRestart}
      ><RotateCcwIcon /></TooltipButton
    >
  {/if}
  {#if status.canSave || saving}
    <TooltipButton
      size="icon-sm"
      label={saving ? "Saving…" : "Save as an audio file"}
      disabled={saving}
      aria-busy={saving}
      onclick={onSave}
      >{#if saving}<LoaderCircleIcon
          class="animate-spin motion-reduce:animate-none"
        />{:else}<DownloadIcon />{/if}</TooltipButton
    >
  {/if}
  {#if status.canStop}
    <TooltipButton size="icon-sm" label="Stop" onclick={onStop}
      ><SquareIcon /></TooltipButton
    >
  {:else if status.canClear}
    <TooltipButton size="icon-sm" label="Discard this audio" onclick={onClear}
      ><Trash2Icon /></TooltipButton
    >
  {/if}
</div>
