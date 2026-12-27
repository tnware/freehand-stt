<script lang="ts">
  import ButtonIcon from "$lib/components/ui/button/ButtonIcon.svelte";
  import RotateCcwIcon from "@lucide/svelte/icons/rotate-ccw";

  import PlayIcon from "@lucide/svelte/icons/play";
  import FolderOpenIcon from "@lucide/svelte/icons/folder-open";
  import FileAudioIcon from "@lucide/svelte/icons/file-audio";
  import XIcon from "@lucide/svelte/icons/x";
  import TooltipButton from "$lib/components/ui/button/TooltipButton.svelte";
  import { Button } from "$lib/components/ui/button";
  import { Switch } from "$lib/components/ui/switch";
  import { Label } from "$lib/components/ui/label";
  import { clockLabel } from "$lib/utils/captureClock.svelte";
  import { explainFailure } from "$lib/utils/failure";
  import FeedbackDetails from "$lib/components/common/FeedbackDetails.svelte";
  import WorkflowSettingsButton from "./WorkflowSettingsButton.svelte";
  import {
    FileTranscriptionPhase,
    type FileTranscriptionStatus,
  } from "$lib/state";

  let {
    status,
    startedAt = 0,
    choosing = false,
    starting = false,
    cancelling = false,
    clearing = false,
    blocked = "",
    resettingStreaming = false,
    labelSpeakers = $bindable(false),
    onStartRuntime,
    onChoose,
    onStart,
    onCancel,
    onClear,
    onTryStreamingAgain,
    onOpenSettings,
    optionsDisabled = false,
    showSettings = true,
    stage = false,
  }: {
    status: FileTranscriptionStatus;
    /** Start of the current run in epoch milliseconds; 0 when nothing runs. */
    startedAt?: number;
    choosing?: boolean;
    starting?: boolean;
    cancelling?: boolean;
    clearing?: boolean;
    blocked?: string;
    resettingStreaming?: boolean;
    labelSpeakers?: boolean;
    /** Present when the selected local model only needs starting. */
    onStartRuntime?: () => void;
    onChoose: () => void;
    onStart: () => void;
    onCancel: () => void;
    onClear: () => void;
    onTryStreamingAgain: () => void;
    onOpenSettings: () => void;
    optionsDisabled?: boolean;
    showSettings?: boolean;
    /** Fill the page as its one focal area while there is no transcript. */
    stage?: boolean;
  } = $props();

  const uid = $props.id();
  const hasFile = $derived(
    status.phase !== FileTranscriptionPhase.FileTranscriptionEmpty,
  );
  const uploading = $derived(
    status.phase === FileTranscriptionPhase.FileTranscriptionUploading,
  );
  const working = $derived(
    uploading ||
      status.phase === FileTranscriptionPhase.FileTranscriptionProcessing ||
      status.phase === FileTranscriptionPhase.FileTranscriptionStreaming ||
      status.phase === FileTranscriptionPhase.FileTranscriptionCancelling,
  );
  const busy = $derived(choosing || starting || clearing || resettingStreaming);
  const failed = $derived(
    status.phase === FileTranscriptionPhase.FileTranscriptionFailed,
  );
  const completed = $derived(
    status.phase === FileTranscriptionPhase.FileTranscriptionCompleted,
  );
  const uploaded = $derived(status.bytesUploaded ?? 0);
  const size = $derived(status.fileSize ?? 0);
  const percent = $derived(
    size > 0 ? Math.min(100, Math.round((uploaded / size) * 100)) : 0,
  );

  // Servers rarely report progress, so a long file at least shows its clock.
  let now = $state(Date.now());
  $effect(() => {
    if (!startedAt) return;
    now = Date.now();
    const timer = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(timer);
  });
  const elapsed = $derived(
    clockLabel(Math.max(0, Math.floor((now - startedAt) / 1000))),
  );

  // Details keeps the exact error; this line is for deciding what to do next.
  const failure = $derived.by(() => {
    const explained = explainFailure(
      status.message,
      "The server did not return a transcript.",
    );
    // Servers refuse an overlong or unreadable file with 400.
    if (/^http \(400\)/.test(status.message ?? ""))
      return status.diarizationRequested
        ? "The server refused this file (400). It may be too long, or no speaker model is loaded."
        : "The server refused this file (400). It may be too long or in a format the server can't read.";
    return explained.text;
  });

  function formatBytes(bytes: number): string {
    if (!bytes) return "";
    const units = ["KB", "MB", "GB"];
    let value = bytes / 1024;
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
      value /= 1024;
      unit += 1;
    }
    return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
  }
</script>

<!--
  File selection and request actions remain together above the transcript.
-->
<section
  class="transport @container"
  data-stage={stage ? "" : undefined}
  data-has-file={hasFile ? "" : undefined}
  aria-label="Audio file"
  data-state={status.phase}
>
  <div class="transport-row">
    <div class="transport-file">
      {#if hasFile}
        <FileAudioIcon class="content-section-icon" aria-hidden="true" />
        <span class="transport-filename">
          <span class="content-value block truncate" title={status.fileName}
            >{status.fileName || "Audio file"}</span
          >
          <span class="content-meta block truncate tabular-nums">
            {formatBytes(size) || "size unknown"}{uploading
              ? ` · ${percent}% sent`
              : ""}{working && startedAt ? ` · ${elapsed}` : ""}
          </span>
        </span>
        {#if !working}
          <TooltipButton
            label="Clear selected audio file"
            onclick={onClear}
            aria-busy={clearing}
            disabled={busy}
            ><ButtonIcon icon={XIcon} busy={clearing} /></TooltipButton
          >
        {/if}
      {:else}
        <Button
          size="sm"
          class="transport-primary"
          onclick={onChoose}
          aria-busy={choosing}
          disabled={busy || !!blocked}
          title={blocked || "Choose an audio file"}
        >
          <ButtonIcon icon={FolderOpenIcon} busy={choosing} />
          Choose audio file
        </Button>
        <span class="transport-meta"
          >{blocked || "The transcript opens here, ready to copy."}</span
        >
      {/if}
      {#if onStartRuntime && !working}
        <Button size="sm" onclick={onStartRuntime}><PlayIcon />Start it</Button>
      {/if}
      {#if hasFile}
        <Button
          variant="outline"
          size="sm"
          onclick={onChoose}
          aria-busy={choosing}
          disabled={busy || working || !!blocked}
          aria-label="Change audio file"
          ><ButtonIcon icon={FolderOpenIcon} busy={choosing} />Change</Button
        >
      {/if}
    </div>

    <div class="transport-actions">
      {#if hasFile && status.diarizationAvailable && !working}
        <div class="mr-2 flex items-center gap-2">
          <Switch
            id={`${uid}-speakers`}
            bind:checked={labelSpeakers}
            disabled={busy || !!blocked}
            aria-describedby={labelSpeakers ? `${uid}-speaker-hint` : undefined}
          />
          <Label for={`${uid}-speakers`}>Label speakers</Label>
        </div>
      {/if}
      {#if showSettings}<WorkflowSettingsButton
          label="Audio file settings"
          disabled={optionsDisabled}
          onclick={onOpenSettings}
        />{/if}
      {#if status.streamingUnavailable && !status.streamingProfileUnavailable && !working && !labelSpeakers}
        <Button
          variant="ghost"
          size="sm"
          onclick={onTryStreamingAgain}
          aria-busy={resettingStreaming}
          disabled={busy || !!blocked}
          ><ButtonIcon icon={RotateCcwIcon} busy={resettingStreaming} />Try
          streaming</Button
        >
      {/if}
      {#if working}
        <Button
          size="sm"
          variant="outline"
          onclick={onCancel}
          aria-busy={cancelling ||
            status.phase === FileTranscriptionPhase.FileTranscriptionCancelling}
          disabled={cancelling || !status.canCancel}
        >
          <ButtonIcon
            icon={XIcon}
            busy={cancelling ||
              status.phase ===
                FileTranscriptionPhase.FileTranscriptionCancelling}
          />
          {cancelling ||
          status.phase === FileTranscriptionPhase.FileTranscriptionCancelling
            ? "Cancelling…"
            : "Cancel"}
        </Button>
      {:else if hasFile}
        <Button
          size="sm"
          variant={completed ? "outline" : "default"}
          class="transport-primary"
          onclick={onStart}
          aria-busy={starting}
          disabled={busy || !status.canStart || !!blocked}
        >
          <ButtonIcon
            icon={failed || completed ? RotateCcwIcon : PlayIcon}
            busy={starting}
          />
          {starting
            ? "Starting…"
            : failed
              ? "Retry"
              : completed
                ? "Transcribe again"
                : "Transcribe"}
        </Button>
      {/if}
    </div>
  </div>

  {#if labelSpeakers && !working && status.diarizationAvailable}
    <p class="content-meta" id={`${uid}-speaker-hint`}>
      {completed && status.speakerRevision
        ? "Transcribing again replaces this result and its speaker edits."
        : "Get the complete transcript with editable speaker names. Streaming and cleanup are off for this request."}
    </p>
  {/if}

  {#if failed}
    <div
      class="flex items-start justify-between gap-2 text-xs text-destructive"
      role="status"
    >
      <span class="line-clamp-2 min-w-0 break-words pt-1"
        ><span class="font-medium">Transcription failed.</span>
        {failure}</span
      ><FeedbackDetails
        title="Transcription failed"
        label="File transcription error details"
        message={status.message || "The server did not return a transcript."}
        actionLabel="Transcription settings"
        onAction={onOpenSettings}
      />
    </div>
  {:else if status.message || (blocked && hasFile)}
    <!-- The transcript below says the same thing once it has arrived. -->
    <p
      class={completed &&
      status.transcript &&
      !status.transcriptKept &&
      !blocked &&
      !(status.diarizationRequested && !status.speakerRevision)
        ? "sr-only"
        : "content-meta"}
      role="status"
    >
      {blocked || status.message}
    </p>
  {/if}

  {#if uploading}
    <div
      class="h-1 overflow-hidden rounded-full bg-meter-rest"
      role="progressbar"
      aria-valuenow={percent}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label="Upload progress"
    >
      <span
        class="block h-full rounded-full bg-meter transition-[width]"
        style:width={`${percent}%`}
      ></span>
    </div>
  {/if}

  {#if status.streamingNotice && !status.streamingProfileUnavailable && !labelSpeakers}
    <p class="content-meta">
      {status.streamingNotice}
    </p>
  {/if}
</section>
