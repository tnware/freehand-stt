<script lang="ts">
  import PencilIcon from "@lucide/svelte/icons/pencil";
  import RotateCcwIcon from "@lucide/svelte/icons/rotate-ccw";
  import type { FileSpeakers } from "$lib/stores/file-speakers.svelte";
  import {
    speakerClock,
    type speakerTimeline,
  } from "$lib/utils/speakerTimeline";
  import { Button } from "$lib/components/ui/button";

  let {
    timeline,
    speakers,
  }: {
    timeline: ReturnType<typeof speakerTimeline>;
    speakers: FileSpeakers;
  } = $props();

  async function commit(input: HTMLInputElement, id: string, current: string) {
    const next = input.value.trim();
    input.value = next;
    if (next !== current && !(await speakers.rename(id, next)))
      input.value =
        speakers.result?.speakers?.find((speaker) => speaker.id === id)?.name ??
        current;
  }

  function finish(
    event: KeyboardEvent & { currentTarget: HTMLInputElement },
    current: string,
  ) {
    if (event.isComposing) return;
    if (event.key === "Escape") event.currentTarget.value = current;
    if (event.key === "Enter" || event.key === "Escape") {
      event.preventDefault();
      event.currentTarget.blur();
    }
  }
</script>

<section aria-label="Speakers" class="lanes">
  {#each timeline.lanes as lane (lane.id)}
    <div class="lane" style:--ink={lane.color}>
      {#if lane.id}
        <div class="edit">
          <input
            type="text"
            aria-label={`Rename ${lane.fallback} for all turns`}
            title={lane.label}
            placeholder={lane.fallback}
            value={lane.name}
            autocomplete="off"
            spellcheck={false}
            maxlength={96}
            onkeydown={(event) => finish(event, lane.name)}
            onblur={(event) =>
              void commit(event.currentTarget, lane.id, lane.name)}
          />
          {#if lane.name}
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={`Reset name for ${lane.fallback}`}
              title={`Reset to ${lane.fallback}`}
              onclick={() => speakers.rename(lane.id, "")}
              ><RotateCcwIcon /></Button
            >
          {:else}
            <PencilIcon
              aria-hidden="true"
              class="mr-2 size-3.5 shrink-0 text-muted-foreground"
            />
          {/if}
        </div>
      {:else}
        <span class="unknown">Unknown</span>
      {/if}
      {#if timeline.end}
        <svg
          class="track"
          role="img"
          aria-label={`${lane.label}, ${lane.count} timed ${timeline.measured ? "interval" : "turn"}${lane.count === 1 ? "" : "s"}`}
          viewBox={`0 0 ${timeline.end} 1`}
          preserveAspectRatio="none"
        >
          <path fill="var(--ink)" d={lane.path} />
          {#if lane.dividers}
            <path
              d={lane.dividers}
              stroke="var(--background)"
              stroke-width="1.5"
              vector-effect="non-scaling-stroke"
            />
          {/if}
        </svg>
      {/if}
    </div>
  {/each}
  {#if timeline.end}
    <div class="scale" aria-hidden="true">
      {#each [0, 0.25, 0.5, 0.75, 1] as fraction (fraction)}
        <span>{speakerClock(timeline.end * fraction)}</span>
      {/each}
    </div>
  {/if}
  <div class="flex flex-wrap items-center justify-between gap-2">
    <p class="content-meta">
      {#if timeline.measured}
        Measured speaker activity. Turn corrections only affect the transcript.
      {:else if !timeline.end}
        This transcript has no timestamps.
      {:else}
        Turn times come from the transcript and can include pauses.{timeline.untimed
          ? " Untimed turns stay off the timeline."
          : ""}
      {/if}
      Edit a name for all turns.{!timeline.measured
        ? " Use a turn’s menu to change just that turn."
        : ""}
    </p>
    {#if !timeline.measured && timeline.corrected}
      <Button
        size="xs"
        variant="outline"
        onclick={() => speakers.resetAssignments()}
      >
        Reset turn assignments
      </Button>
    {/if}
  </div>
</section>

<style>
  .lanes {
    --name: 10.5rem;
    --gap: 0.875rem;
    display: grid;
    gap: 0.375rem;
    margin-block: 1rem;
  }
  .lane {
    display: grid;
    grid-template-columns: var(--name) minmax(0, 1fr);
    align-items: center;
    gap: var(--gap);
  }
  .edit,
  .unknown {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    min-width: 0;
    min-height: 2rem;
    padding-left: 0.5rem;
    font-weight: 500;
  }
  .edit {
    border-radius: var(--l-r);
    border: 1px solid var(--input);
    background: var(--well);
  }
  .edit:focus-within {
    outline: 2px solid var(--ring);
    outline-offset: 1px;
  }
  .edit input {
    min-width: 0;
    width: 100%;
    height: 1.875rem;
    background: transparent;
    text-overflow: ellipsis;
    outline: none;
  }
  .edit input::placeholder {
    color: var(--foreground);
  }
  .edit::before,
  .unknown::before {
    content: "";
    flex: none;
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: var(--ink);
  }
  .track {
    width: 100%;
    height: 0.875rem;
    border-radius: 3px;
    background: var(--accent-wash);
  }
  .scale {
    display: flex;
    justify-content: space-between;
    margin-left: calc(var(--name) + var(--gap));
    color: var(--muted-foreground);
    font: 11px var(--font-mono);
    white-space: nowrap;
  }
  @container speakers (max-width: 630px) {
    .lanes {
      --name: 9rem;
      --gap: 0.5rem;
    }
    .scale span:nth-child(even) {
      display: none;
    }
  }
  @container speakers (max-width: 430px) {
    .scale span:not(:last-child) {
      display: none;
    }
    .scale {
      justify-content: flex-end;
    }
  }
</style>
