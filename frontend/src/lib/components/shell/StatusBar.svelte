<script lang="ts">
  import { tick } from "svelte";
  import * as Popover from "$lib/components/ui/popover";
  import ChevronUpIcon from "@lucide/svelte/icons/chevron-up";
  import CircleHelpIcon from "@lucide/svelte/icons/circle-help";
  import TaskConnectionPanel from "./TaskConnectionPanel.svelte";
  import ResourceStatus from "./ResourceStatus.svelte";
  import type { ResourceState } from "$lib/stores/resources.svelte";
  import ShortcutKeys from "$lib/components/common/ShortcutKeys.svelte";
  import { Button } from "$lib/components/ui/button";
  import { elapsedSeconds, State, type Status } from "$lib/state";
  import { Purpose } from "$bindings/savedconnection";
  import { isCopyRequired } from "$lib/utils/status";
  import {
    connectionSucceeded,
    type TaskConnectionDetails,
    type TaskConnectionStatus,
  } from "$lib/utils/connection";

  let {
    dictation,
    resources,
    now,
    toggleShortcut = "",
    setupCompleted = true,
    unavailable = "",
    unavailableAttention = false,
    connectionState,
    connectionDetails,
    disabled = false,
    onCheck,
    onEdit,
    onSettings,
    aboutOpen = false,
    onAbout,
    onOpenVoice,
    onUpdate,
  }: {
    dictation: Status;
    resources?: ResourceState;
    now: number;
    toggleShortcut?: string;
    setupCompleted?: boolean;
    /** Why recording cannot start yet, empty when it can. */
    unavailable?: string;
    /** The reason is a problem, not a step still to take. */
    unavailableAttention?: boolean;
    connectionState: TaskConnectionStatus;
    connectionDetails: TaskConnectionDetails;
    disabled?: boolean;
    onCheck: () => void;
    onEdit: () => void;
    onSettings: () => void;
    aboutOpen?: boolean;
    onAbout: () => void;
    /** Left out on the Voice page, which already shows the details. */
    onOpenVoice?: () => void;
    /** Present while a newer version has been found. */
    onUpdate?: () => void;
  } = $props();

  let open = $state(false);
  async function navigate(action: () => void) {
    open = false;
    await tick();
    action();
  }

  /** Worth a place only when there is something to show or fix. */
  const showConnection = $derived(
    !!connectionDetails.selected &&
      connectionDetails.enabled &&
      !(unavailable && connectionDetails.purpose === Purpose.Voice),
  );
  const healthy = $derived(
    !connectionState.failed &&
      !!connectionDetails.result &&
      !connectionDetails.busy &&
      connectionDetails.runtime?.ready !== false &&
      connectionSucceeded(connectionDetails.result),
  );

  const clock = $derived.by(() => {
    const seconds = elapsedSeconds(dictation, now);
    const minutes = Math.floor(seconds / 60);
    return `${String(minutes).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
  });

  /*
   * One canonical home for capture state, present on every pane. The chain's
   * input stage owns the rich control; this owns the fact, so moving to
   * Settings or Text to speech never hides whether the recorder is live.
   */
  const capture = $derived.by(() => {
    if (isCopyRequired(dictation))
      return {
        label: "Ready to copy",
        live: false,
        tone: dictation.copyExpected ? "idle" : "warn",
      };
    switch (dictation.state) {
      case State.Recording:
        return { label: "Recording", live: true, tone: "record" };
      case State.Transcribing:
        return { label: "Transcribing", live: true, tone: "busy" };
      case State.PostProcessing:
        return { label: "Cleaning up", live: true, tone: "busy" };
      case State.Ready:
        return { label: "Checking where to type", live: true, tone: "busy" };
      case State.Cancelling:
        return { label: "Cancelling", live: true, tone: "busy" };
      case State.Failed:
        return {
          label: dictation.startRejected ? "Did not start" : "Dictation failed",
          live: false,
          tone: "bad",
        };
      default:
        return {
          label: setupCompleted ? unavailable || "Ready" : "Not set up yet",
          live: false,
          tone: setupCompleted && unavailableAttention ? "warn" : "idle",
        };
    }
  });
</script>

<!-- Endpoint reachability is different from capture state; both are ambient,
     so both live here rather than being restated inside each pane. -->
<footer
  class="status-bar flex h-6 shrink-0 items-center justify-between gap-2 border-t px-3 text-xs leading-none"
  data-tone={capture.tone}
>
  <div class="flex min-w-0 flex-1 items-center gap-2.5">
    <span
      class="flex shrink-0 items-center gap-2 rounded-sm px-1.5 py-1 {capture.tone ===
      'record'
        ? 'bg-record-wash text-record-text'
        : ''}"
    >
      <span
        class="size-2 shrink-0 rounded-full {capture.tone === 'record'
          ? 'bg-record'
          : capture.tone === 'warn'
            ? 'bg-warning'
            : capture.tone === 'bad'
              ? 'bg-destructive'
              : capture.tone === 'busy'
                ? 'bg-primary'
                : 'border border-muted-foreground'}"
        aria-hidden="true"
      ></span>
      {#if dictation.state === State.Failed && onOpenVoice}
        <button
          type="button"
          class="figure rounded-sm font-medium underline decoration-dotted underline-offset-4 hover:decoration-solid focus-visible:outline-2 focus-visible:outline-ring"
          title="Open Voice for details"
          onclick={onOpenVoice}><span role="status">{capture.label}</span></button
        >
      {:else}
        <span class="figure font-medium" role="status">{capture.label}</span>
      {/if}
      {#if dictation.state === State.Recording}
        <span class="figure font-medium" aria-label={`Recording time ${clock}`}
          >{clock}</span
        >
      {/if}
      {#if !capture.live && !isCopyRequired(dictation) && toggleShortcut && setupCompleted && !unavailable}
        <span class="hidden min-[760px]:inline">
          <ShortcutKeys value={toggleShortcut} label="Recording shortcut" />
        </span>
      {/if}
    </span>

    {#if showConnection}
    <span class="h-3 w-px shrink-0 bg-border" aria-hidden="true"></span>

    <Popover.Root bind:open>
      <Popover.Trigger
        title={connectionState.failed ? connectionState.title : undefined}
        aria-label={`${connectionState.scope} server status: ${connectionState.label}`}
        class="flex h-6 min-w-0 items-center gap-2 rounded-sm px-1.5 text-left transition-colors hover:bg-subtle-fill-hover aria-expanded:bg-subtle-fill-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      >
        <span
          class="size-2 shrink-0 rounded-full {connectionState.dot}"
          aria-hidden="true"
        ></span>
        <!-- Each task can use another server, so the light says whose it is. -->
        <span class="hidden shrink-0 text-ink-quiet min-[640px]:inline"
          >{connectionState.scope}</span
        >
        <span class="truncate text-secondary-foreground"
          >{healthy
            ? connectionDetails.selected?.name
            : connectionState.label}</span
        >
        {#if !healthy && connectionState.detail}<span
            class="hidden truncate text-ink-quiet min-[640px]:inline"
            >{connectionState.detail}</span
          >{/if}
        <ChevronUpIcon class="size-3 shrink-0 text-muted-foreground" />
      </Popover.Trigger>
      <Popover.Content
        side="top"
        align="start"
        role="dialog"
        aria-label="Server in use"
        class="w-[440px] max-w-[calc(100vw-24px)]"
      >
        {#key `${connectionDetails.purpose}:${connectionDetails.selected?.id ?? ""}`}
          <TaskConnectionPanel
            details={connectionDetails}
            requestFailure={connectionState.failed ? connectionState.title : ""}
            {disabled}
            {onCheck}
            onEdit={() => void navigate(onEdit)}
            onSettings={() => void navigate(onSettings)}
          />
        {/key}
      </Popover.Content>
    </Popover.Root>
    {/if}
  </div>

  <div class="flex shrink-0 items-center gap-2.5">
    {#if onUpdate}
      <Button
        variant="ghost"
        size="xs"
        class="h-6 rounded-sm px-1.5 text-xs font-medium text-accent-text focus-visible:ring-inset"
        onclick={onUpdate}
      >
        Update available
      </Button>
    {/if}
    {#if resources}<ResourceStatus {resources} />{/if}
    <Button
      variant="ghost"
      size="xs"
      class="-mr-1 h-6 rounded-sm px-1.5 text-xs font-normal text-secondary-foreground hover:text-foreground focus-visible:ring-inset"
      onclick={onAbout}
      aria-label={aboutOpen ? "Focus About" : "Open About"}
      title={aboutOpen ? "Focus About" : "Open About"}
    >
      <CircleHelpIcon class="size-3" />
    </Button>
  </div>
</footer>

<style>
  /* The bar carries the capture state as a surface, so a live recorder is
     visible from across the room without a second indicator anywhere else. */
  .status-bar {
    border-color: var(--hairline);
    background: var(--layer-fill);
  }
  .status-bar[data-tone="record"] {
    border-color: var(--record-edge);
    background: color-mix(in srgb, var(--record) 9%, var(--layer-fill));
  }
</style>
