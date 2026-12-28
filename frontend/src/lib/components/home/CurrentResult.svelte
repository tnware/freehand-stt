<script lang="ts">
  import { fromAction } from "svelte/attachments";
  import ButtonIcon from "$lib/components/ui/button/ButtonIcon.svelte";
  import Volume2Icon from "@lucide/svelte/icons/volume-2";
  import CopyIcon from "@lucide/svelte/icons/copy";
  import DownloadIcon from "@lucide/svelte/icons/download";
  import CheckIcon from "@lucide/svelte/icons/check";
  import EraserIcon from "@lucide/svelte/icons/eraser";

  import EmptyState from "$lib/components/common/EmptyState.svelte";
  import TranscriptText from "$lib/components/common/TranscriptText.svelte";
  import { followTranscript } from "$lib/utils/transcriptScroll";
  import { onDestroy } from "svelte";
  import { CopyFeedback } from "$lib/utils/copyFeedback.svelte";
  import StatusBadge from "$lib/components/common/StatusBadge.svelte";
  import { Button } from "$lib/components/ui/button";
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import AudioLinesIcon from "@lucide/svelte/icons/audio-lines";
  import FileAudioIcon from "@lucide/svelte/icons/file-audio";
  import SpeakerTranscript from "./SpeakerTranscript.svelte";
  import type { FileSpeakers } from "$lib/stores/file-speakers.svelte";
  let {
    speakers,
    live = false,
    finishing = false,
    liveFinal = "",
    livePartial = "",
    liveNote = "",
    resultKey,
    mode,
    text,
    earlier = false,
    working,
    canCopy,
    recovery = false,
    copyExpected = false,
    message = "",
    failed = false,
    onCopy,
    onSave,
    onClear,
    onListen,
    listenBusy = false,
    listenDisabled = false,
  }: {
    speakers?: FileSpeakers;
    live?: boolean;
    /** Recording has stopped and the server is completing the live text. */
    finishing?: boolean;
    liveFinal?: string;
    livePartial?: string;
    /** What live typing is doing, such as waiting for held keys. */
    liveNote?: string;
    resultKey: string;
    mode: "voice" | "file";
    text: string;
    /** The text is from before the run now working or just ended without any. */
    earlier?: boolean;
    working: boolean;
    canCopy: boolean;
    recovery?: boolean;
    /** Manual copy was chosen, so the result is simply finished. */
    copyExpected?: boolean;
    message?: string;
    failed?: boolean;
    onCopy: () => Promise<boolean>;
    /** Offered where keeping the text as a file makes sense. */
    onSave?: () => Promise<boolean>;
    onClear: () => void;
    onListen?: () => void;
    listenBusy?: boolean;
    listenDisabled?: boolean;
  } = $props();
  const feedback = new CopyFeedback();
  const saved = new CopyFeedback();
  onDestroy(() => {
    feedback.dispose();
    saved.dispose();
  });
  let following = $state(true);
  let jump = $state(0);
  const copyKey = $derived(
    speakers?.result
      ? `${resultKey}:${speakers.result.revision}:${speakers.view}:${speakers.timestamps}`
      : resultKey,
  );
  const undeliverable = $derived(
    working || !canCopy || !!speakers?.loading || !!speakers?.measuredSilence,
  );
  async function copy() {
    const selected = speakers?.result ? speakers : undefined;
    // A name committed on blur may still be saving when Copy is clicked.
    if (selected)
      await feedback.copy(
        () => copyKey,
        () => selected.copy(),
      );
    else await feedback.copy(copyKey, onCopy);
  }
</script>

<section
  class={[
    "@container flex min-h-40 flex-1 flex-col overflow-hidden",
    { "speaker-result": !!speakers?.result },
  ]}
  aria-label="Current result"
>
  <div class="workbench-toolbar result-toolbar">
    <h2 class="content-section-title">
      {earlier && !live ? "Previous transcript" : "Transcript"}
    </h2>
    <div
      class={text && !live && !recovery && (earlier || (!working && !failed))
        ? "sr-only"
        : "mr-auto min-w-0"}
      role="status"
    >
      <StatusBadge
        tone={recovery
          ? copyExpected
            ? "neutral"
            : "warning"
          : failed
            ? "danger"
            : live && !finishing
              ? "recording"
              : working
                ? "accent"
                : "neutral"}
        dot={live && !finishing}
        pulse={live && !finishing}
      >
        {live
          ? finishing
            ? "Finishing"
            : "Live"
          : working
            ? "In progress"
            : recovery
              ? "Ready to copy"
              : failed
                ? "Needs attention"
                : text
                  ? "Ready"
                  : mode === "file"
                    ? "No transcript yet"
                    : "Nothing recorded yet"}
      </StatusBadge>
    </div>
    {#if text}
      <div class="ml-auto flex shrink-0 items-center gap-1">
        {#if onListen}<Button
            variant="outline"
            size="xs"
            class="min-w-18"
            disabled={working || !canCopy || listenDisabled}
            aria-label={listenBusy
              ? "Preparing speech for this transcript"
              : "Listen"}
            aria-busy={listenBusy}
            title={listenBusy
              ? "Preparing speech for this transcript"
              : listenDisabled
                ? "Wait for speech generation to finish"
                : speakers
                  ? "Listen to the original words"
                  : "Listen to transcript"}
            onclick={onListen}
            ><ButtonIcon icon={Volume2Icon} busy={listenBusy} />Listen</Button
          >{/if}
        <Button variant="ghost" size="xs" disabled={working} onclick={onClear}
          ><ButtonIcon icon={EraserIcon} />Clear</Button
        >
        {#if onSave}<Button
            variant="outline"
            size="xs"
            class="min-w-18"
            disabled={undeliverable}
            title="Save this transcript as a text file"
            onclick={() => void saved.copy(copyKey, onSave)}
            ><ButtonIcon
              icon={saved.key === copyKey ? CheckIcon : DownloadIcon}
            />{saved.key === copyKey ? "Saved" : "Save"}</Button
          >{/if}
        <Button
          size="xs"
          class="min-w-20"
          disabled={undeliverable}
          onclick={copy}
          ><ButtonIcon
            icon={feedback.key === copyKey ? CheckIcon : CopyIcon}
          />{feedback.key === copyKey ? "Copied" : "Copy"}</Button
        >
      </div>
    {/if}
  </div>
  <div class="flex min-h-0 flex-1 flex-col">
    <div
      class="min-h-0 flex-1 overflow-y-auto overscroll-contain [overflow-anchor:none]"
      {@attach fromAction(followTranscript, () => ({
        key: resultKey,
        content: `${text}\n${liveFinal}\n${livePartial}`,
        streaming: live || working,
        jump,
        onFollowingChange: (value) => (following = value),
      }))}
    >
      <div class="flex min-h-full flex-col">
        {#if message || (recovery && !copyExpected)}
          <div class="result-note" role="status">
            <p
              class={["text-xs leading-relaxed text-secondary-foreground", { "text-warning": recovery && !copyExpected, "text-destructive": failed && !recovery }]}
            >
              {message ||
                "Freehand kept this result because it could not insert it. Copy it when you’re ready."}
            </p>
          </div>
        {/if}
        {#if speakers?.result}
          {#key speakers.generation}
            <SpeakerTranscript {speakers} result={speakers.result} raw={text} />
          {/key}
        {:else if live || text}
          <div class="result-body">
            {#if speakers}
              {#if speakers.loading}
                <p class="content-meta mb-3" role="status">
                  Loading speaker labels…
                </p>
              {:else}
                <Button
                  variant="outline"
                  size="xs"
                  onclick={() => speakers?.refresh()}
                  >Reload speaker labels</Button
                >
              {/if}
            {/if}
            {#if live && !finishing}
              <p class="content-meta mb-3" role="status">
                {liveNote || "Live preview · text may change"}
              </p>
            {/if}
            <TranscriptText
              content={{
                key: resultKey,
                text: live ? liveFinal : text,
                partial: live
                  ? `${liveFinal && livePartial ? " " : ""}${livePartial || (!liveFinal ? "Listening…" : "")}`
                  : undefined,
              }}
              label={live ? "Live transcript" : "Current transcript"}
              class={earlier && working
                ? "reading-text text-muted-foreground"
                : "reading-text"}
            />
          </div>
        {:else if !message}
          <EmptyState
            icon={working
              ? LoaderCircleIcon
              : mode === "file"
                ? FileAudioIcon
                : AudioLinesIcon}
            busy={working}
            title={failed
              ? "No transcript to show"
              : working
                ? "Your result will appear here"
                : mode === "file"
                  ? "Turn an audio file into text"
                  : "Speak into the application you’re using"}
            description={failed
              ? mode === "file"
                ? "Use Retry above, or choose another file."
                : "Start another recording when you’re ready."
              : working
                ? "You can keep working while Freehand finishes."
                : mode === "file"
                  ? "Choose a file above. The transcript stays available here for inspection and copying."
                  : "Use your recording shortcut from any application. Your latest transcript will also appear here."}
          />
        {/if}
      </div>
    </div>
    {#if !speakers && !following && (text || liveFinal || livePartial)}
      <div
        class="flex min-h-8 shrink-0 items-center justify-center border-t border-hairline px-3"
      >
        <Button variant="ghost" size="sm" onclick={() => jump++}
          >Jump to latest</Button
        >
      </div>
    {/if}
  </div>
</section>

<style>
  /* Keep the reading measure and make room for the speaker and time columns. */
  .speaker-result > .result-toolbar,
  .speaker-result :global(.speaker-transcript) {
    max-width: calc(76ch + 15rem + var(--l-inset) * 2);
  }
</style>
