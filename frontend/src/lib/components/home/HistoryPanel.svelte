<script lang="ts">
  import EmptyState from "$lib/components/common/EmptyState.svelte";
  import HistoryIcon from "@lucide/svelte/icons/history";
  import HistoryList from "$lib/components/history/HistoryList.svelte";
  import TurnOnHistory from "$lib/components/history/TurnOnHistory.svelte";
  import type { SettingsEditor } from "$lib/stores/editor.svelte";
  import {
    FileTranscriptionPhase,
    type FileTranscriptionStatus,
    type HistoryEntry,
    type HistoryTextVersion,
    type TTSStatus,
  } from "$lib/state";
  import { fileWorking } from "$lib/stores/files.svelte";

  let {
    enabled = false,
    entries,
    fileStatus,
    fileHistoryGeneration,
    editor,
    onOpenSettings,
    onCopy,
    onCopyVersion,
    onDelete,
    onCopyFile,
    ttsEnabled = false,
    ttsAvailable = true,
    ttsStatus,
    ttsPending,
    onListen,
    onListenFile,
  }: {
    enabled?: boolean;
    entries: HistoryEntry[];
    fileStatus: FileTranscriptionStatus;
    fileHistoryGeneration: number;
    editor: SettingsEditor;
    onOpenSettings: () => void;
    onCopy: (id: number) => Promise<boolean>;
    onCopyVersion: (
      id: number,
      version: HistoryTextVersion,
    ) => Promise<boolean>;
    onDelete: (id: number) => Promise<boolean>;
    onCopyFile: () => Promise<boolean>;
    ttsEnabled?: boolean;
    ttsAvailable?: boolean;
    ttsStatus: TTSStatus;
    ttsPending?: Pick<TTSStatus, "source" | "historyID">;
    onListen: (id: number, version: HistoryTextVersion) => void;
    onListenFile: () => void;
  } = $props();

  const working = $derived(fileWorking(fileStatus.phase));
  const fileFinished = $derived(
    fileStatus.phase === FileTranscriptionPhase.FileTranscriptionCompleted ||
      fileStatus.phase === FileTranscriptionPhase.FileTranscriptionFailed,
  );
  const fileResultRetained = $derived(
    enabled &&
      fileStatus.phase === FileTranscriptionPhase.FileTranscriptionCompleted &&
      fileHistoryGeneration === fileStatus.generation,
  );
  const live = $derived.by(() => {
    if ((!working && !fileFinished) || fileResultRetained) return undefined;
    if (
      fileStatus.phase === FileTranscriptionPhase.FileTranscriptionFailed &&
      !fileStatus.transcript
    ) {
      return undefined;
    }
    let status = "preparing";
    if (
      fileStatus.phase === FileTranscriptionPhase.FileTranscriptionUploading
    ) {
      status = "uploading";
    } else if (
      fileStatus.phase === FileTranscriptionPhase.FileTranscriptionStreaming
    ) {
      status = "streaming";
    } else if (
      fileStatus.phase === FileTranscriptionPhase.FileTranscriptionProcessing
    ) {
      status = "processing";
    } else if (
      fileStatus.phase === FileTranscriptionPhase.FileTranscriptionCancelling
    ) {
      status = "cancelling";
    } else if (
      fileStatus.phase === FileTranscriptionPhase.FileTranscriptionFailed
    ) {
      status = "partial result";
    } else if (
      fileStatus.phase === FileTranscriptionPhase.FileTranscriptionCompleted
    ) {
      status = "audio file";
    }
    const text = fileStatus.transcript ?? "";
    return {
      generation: fileStatus.generation,
      text,
      fileName: fileStatus.fileName ?? "Audio file",
      status,
      characterCount: Array.from(text).length,
      working,
      canCopy: !working && fileStatus.canCopy,
      failed:
        fileStatus.phase === FileTranscriptionPhase.FileTranscriptionFailed,
    };
  });
</script>

<section
  class="flex min-h-0 flex-1 flex-col overflow-hidden"
  aria-label="Transcript history"
>
    {#if enabled || entries.length > 0 || live}
      <HistoryList
        {entries}
        {live}
        {onCopy}
        {onCopyVersion}
        {onDelete}
        onCopyLive={onCopyFile}
        {ttsEnabled}
        {ttsAvailable}
        {ttsStatus}
        {ttsPending}
        {onListen}
        onListenLive={onListenFile}
      />
    {:else}
      <div class="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <EmptyState
          variant="compact"
          icon={HistoryIcon}
          title="History is off"
          description="Keeps your recent transcripts until you quit."
        >
          {#snippet actions()}
            <TurnOnHistory {editor} {onOpenSettings} />
          {/snippet}
        </EmptyState>
      </div>
    {/if}
</section>
