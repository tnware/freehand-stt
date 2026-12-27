<script lang="ts">
  import { tick } from "svelte";
  import ChevronDownIcon from "@lucide/svelte/icons/chevron-down";
  import { Button } from "$lib/components/ui/button";
  import { Checkbox } from "$lib/components/ui/checkbox";
  import { Label } from "$lib/components/ui/label";
  import * as ToggleGroup from "$lib/components/ui/toggle-group";
  import TranscriptText from "$lib/components/common/TranscriptText.svelte";
  import type { SpeakerResult } from "$bindings/filetranscription";
  import type { FileSpeakers } from "$lib/stores/file-speakers.svelte";
  import {
    speakerClock,
    speakerTime,
    speakerTimeline,
  } from "$lib/utils/speakerTimeline";
  import SpeakerLanes from "./SpeakerLanes.svelte";

  let {
    speakers,
    result,
    raw,
  }: {
    speakers: FileSpeakers;
    result: SpeakerResult;
    raw: string;
  } = $props();

  const uid = $props.id();
  const timeline = $derived(
    speakerTimeline(result, speakers.view === "activity"),
  );
  // Keep the number of controls in the DOM independent of recording length.
  const pageSize = 60;
  let start = $state(0);
  const page = $derived(timeline.rows.slice(start, start + pageSize));
  const stampWidth = $derived(
    Math.max(
      5,
      ...page.map((row) =>
        row.timing ? speakerClock(row.timing.start).length : 0,
      ),
    ),
  );

  function setView(view: string) {
    if (view !== "words" && view !== "activity" && view !== "combined") return;
    start = 0;
    speakers.setView(view);
  }

  async function movePage(offset: number) {
    start += offset;
    await tick();
    const first = document.getElementById(uid + "-rows");
    first?.scrollIntoView({ block: "start" });
    first?.focus({ preventScroll: true });
  }

  async function assign(select: HTMLSelectElement, index: number) {
    if (!(await speakers.assign(index, select.value))) {
      select.value = speakers.result?.turns?.[index]?.speakerId ?? "";
    }
  }
</script>

<div class="result-body speaker-transcript">
  <div class="flex flex-wrap items-center justify-between gap-2">
    <ToggleGroup.Root
      layout="segments"
      class="max-w-[20rem] grid-cols-[1fr_1.35fr_1fr]"
      type="single"
      size="sm"
      spacing={1}
      aria-label="Transcript view"
      value={speakers.view}
      onValueChange={setView}
    >
      <ToggleGroup.Item value="words">Words only</ToggleGroup.Item>
      <ToggleGroup.Item value="activity">Who spoke when</ToggleGroup.Item>
      <ToggleGroup.Item value="combined">Combined</ToggleGroup.Item>
    </ToggleGroup.Root>
    <div class="flex flex-wrap items-center gap-3">
      {#if speakers.view === "combined" && timeline.end}
        <div class="flex items-center gap-2">
          <Checkbox
            id={`${uid}-timestamps`}
            checked={speakers.timestamps}
            onCheckedChange={(next) => speakers.setTimestamps(next)}
          />
          <Label for={`${uid}-timestamps`}>Include timestamps in copy</Label>
        </div>
      {/if}
      <Button
        size="xs"
        variant="outline"
        aria-expanded={speakers.previewOpen}
        aria-controls={`${uid}-preview`}
        disabled={speakers.measuredSilence}
        onclick={() => speakers.togglePreview()}
        >{speakers.previewOpen
          ? "Hide copy preview"
          : "Preview copied text"}</Button
      >
    </div>
  </div>

  {#if speakers.previewOpen}
    <section class="preview" id={`${uid}-preview`} aria-label="Copy preview">
      {#if speakers.preview === undefined}
        <span role="status">Preparing preview…</span>
      {:else}
        <TranscriptText
          label="Text to copy"
          content={{
            key: `${result.generation}:${result.revision}:${speakers.view}:${speakers.timestamps}`,
            text: speakers.preview,
          }}
          class="font-mono text-xs leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]"
        />
      {/if}
    </section>
  {/if}

  {#if speakers.view === "words"}
    <TranscriptText
      content={{ key: String(result.generation), text: raw }}
      label="Current transcript"
      class="reading-text mt-3"
    />
  {:else}
    <SpeakerLanes {timeline} {speakers} />
    <section
      id={`${uid}-rows`}
      class="border-t border-hairline pt-2"
      style:--stamp={`${stampWidth * 7.4 + 6}px`}
      tabindex="-1"
      aria-label={timeline.measured ? "Speaker activity" : "Speaker turns"}
    >
      {#if speakers.measuredSilence}
        <p role="status">No speaker activity detected.</p>
      {/if}
      {#each page as row (row.index)}
        {const lane = $derived(timeline.byId.get(row.speakerId))}
        {const original = $derived(
          timeline.byId.get(row.originalSpeakerId)?.label ?? "Unknown",
        )}
        {const changed = $derived(row.speakerId !== row.originalSpeakerId)}
        {const span = $derived(
          row.timing
            ? speakerTime(row.timing.start) + "–" + speakerTime(row.timing.end)
            : "Time unavailable",
        )}
        <div
          class={["turn", { "activity-row": speakers.view === "activity" }]}
          style:--ink={lane?.color}
        >
          {#if speakers.view === "combined"}
            <span class="time" title={span}>
              {row.timing ? speakerClock(row.timing.start) : "—"}
            </span>
          {/if}
          {#if timeline.measured}
            <span class="speaker"
              ><span class="truncate">{lane?.label}</span></span
            >
          {:else}
            <div class="speaker choice">
              <select
                aria-label={`Speaker for turn ${row.index + 1}`}
                title={changed
                  ? `${lane?.label} · Originally ${original}`
                  : lane?.label}
                value={row.speakerId}
                onchange={(event) =>
                  void assign(event.currentTarget, row.index)}
              >
                {#each result.speakers ?? [] as speaker (speaker.id)}
                  <option value={speaker.id}>{speaker.label}</option>
                {/each}
                <option value="">Unknown</option>
              </select>
              <ChevronDownIcon
                class="pointer-events-none absolute right-1.5 size-3.5 text-muted-foreground"
                aria-hidden="true"
              />
            </div>
          {/if}
          <div class="body">
            {#if speakers.view === "activity"}
              <span class="font-mono text-xs select-text">{span}</span>
            {:else}
              <span class="select-text whitespace-pre-wrap">{row.text}</span>
            {/if}
            {#if changed}
              <button
                class="ml-2 text-xs text-muted-foreground hover:underline"
                aria-label={`Restore turn ${row.index + 1} to ${original}`}
                onclick={() =>
                  speakers.assign(row.index, row.originalSpeakerId)}
                >Undo speaker change</button
              >
            {/if}
          </div>
        </div>
      {/each}
      {#if timeline.rows.length > pageSize}
        <nav
          class="mt-3 flex flex-wrap items-center justify-between gap-3"
          aria-label="Transcript pages"
        >
          <Button
            size="xs"
            variant="outline"
            disabled={!start}
            onclick={() => movePage(-pageSize)}>Previous</Button
          >
          <span class="content-meta" role="status"
            >{start + 1}–{start + page.length} of {timeline.rows.length}</span
          >
          <Button
            size="xs"
            variant="outline"
            disabled={start + pageSize >= timeline.rows.length}
            onclick={() => movePage(pageSize)}>Next</Button
          >
        </nav>
      {/if}
    </section>
  {/if}
</div>

<style>
  .speaker-transcript {
    container: speakers / inline-size;
  }
  .preview {
    margin-top: 0.75rem;
    max-height: 12rem;
    overflow-y: auto;
    overscroll-behavior: contain;
    border-radius: var(--l-r);
    background: var(--well);
    padding: 0.75rem;
  }
  .turn {
    display: grid;
    grid-template-columns: var(--stamp) minmax(0, 9rem) minmax(0, 1fr);
    align-items: baseline;
    gap: 0.5rem;
    padding-block: 0.25rem;
  }
  .turn.activity-row {
    grid-template-columns: minmax(0, 9rem) minmax(0, 1fr);
  }
  .time {
    color: var(--muted-foreground);
    font: 12px var(--font-mono);
  }
  .speaker {
    display: flex;
    align-items: center;
    gap: 0.375rem;
    position: relative;
    min-width: 0;
    border-radius: var(--l-r);
    padding-inline: 0.375rem;
    font-weight: 500;
  }
  .speaker::before {
    content: "";
    flex: none;
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: var(--ink);
  }
  .choice:hover {
    background: var(--accent-wash);
  }
  .choice:focus-within {
    outline: 2px solid var(--ring);
  }
  .choice select {
    appearance: none;
    width: 100%;
    min-width: 0;
    padding: 0.25rem 1.125rem 0.25rem 0;
    background: transparent;
    text-overflow: ellipsis;
    outline: none;
  }
  .choice option {
    color: var(--popover-foreground);
    background: var(--popover);
  }
  .body {
    font-size: var(--l-read);
    line-height: 1.65;
    overflow-wrap: anywhere;
  }
  @container speakers (max-width: 480px) {
    .turn {
      grid-template-columns: var(--stamp) minmax(0, 1fr);
      gap: 0 0.375rem;
    }
    .speaker {
      max-width: 13rem;
    }
    .body {
      grid-column: 2;
      padding-left: 0.375rem;
    }
    .turn.activity-row {
      grid-template-columns: minmax(0, 1fr);
    }
    .activity-row .body {
      grid-column: 1;
    }
  }
</style>
