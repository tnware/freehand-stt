<script lang="ts">
  import EmptyState from "$lib/components/common/EmptyState.svelte";
  import PaneHeader from "$lib/components/home/PaneHeader.svelte";
  import HistoryIcon from "@lucide/svelte/icons/history";
  import HistoryList from "./HistoryList.svelte";
  import HistoryDetails from "./HistoryDetails.svelte";
  import SidebarContribution from "$lib/components/shell/SidebarContribution.svelte";
  import { getWorkbenchLayout } from "$lib/workbench-layout.svelte";
  import * as ToggleGroup from "$lib/components/ui/toggle-group";
  import TurnOnHistory from "./TurnOnHistory.svelte";
  import HistorySidebar from "./HistorySidebar.svelte";
  import ActionDialog from "$lib/components/common/ActionDialog.svelte";
  import Trash2Icon from "@lucide/svelte/icons/trash-2";
  import { Button } from "$lib/components/ui/button";
  import type { Session } from "$lib/stores/session.svelte";
  import {
    filterHistoryEntries,
    selectedHistoryEntry,
    type HistorySourceFilter,
  } from "$lib/utils/historyBrowser";

  let {
    session,
    asking = $bindable(null),
  }: {
    session: Session;
    /** Both throw away text that cannot be brought back. */
    asking?: "off" | "clear" | null;
  } = $props();

  const layout = getWorkbenchLayout();
  let query = $state("");
  let source = $state<HistorySourceFilter>("all");
  let selectedID = $state<number | null>(null);
  let clearing = $state(false);
  const settings = $derived(session.editor.applied);
  const enabled = $derived(settings?.historyEnabled ?? false);
  const retained = $derived(enabled ? session.history.entries : []);
  const entries = $derived(filterHistoryEntries(retained, query, source));
  const selected = $derived(selectedHistoryEntry(entries, selectedID));
  const filtered = $derived(Boolean(query.trim()) || source !== "all");
  let view = $state<"transcript" | "details">("transcript");

  function choose(id: number) {
    selectedID = id;
    if (layout.compact.current) {
      layout.compactPrimaryOpen = false;
      document
        .querySelector<HTMLButtonElement>(
          'button[aria-label="Toggle primary sidebar"]',
        )
        ?.focus();
    }
  }

  async function drop() {
    if (clearing) return;
    clearing = true;
    const done =
      asking === "clear"
        ? await session.history.clearHistory()
        : await session.editor.updateQuickSettings(
            { historyEnabled: false },
            "history-enabled",
          );
    clearing = false;
    if (done) asking = null;
  }
</script>

<div
  class="history-workbench relative flex min-h-0 min-w-0 flex-1 overflow-hidden"
>
  {#if enabled}
    <SidebarContribution id="history">
      <HistorySidebar
        {entries}
        totalEntries={retained}
        {clearing}
        selectedID={selected?.id}
        bind:query
        bind:source
        onSelect={choose}
        onTurnOff={() => (retained.length ? (asking = "off") : void drop())}
        onClear={() => (asking = "clear")}
      />
    </SidebarContribution>
  {/if}

  <div class="flex min-h-0 min-w-0 flex-1 flex-col">
    <PaneHeader
      title="History"
      icon={HistoryIcon}
      summary={retained.length ? "Kept in memory until you quit." : ""}
    >
      {#snippet actions()}
        {#if selected}
          <ToggleGroup.Root
            layout="segments"
            class="grid-cols-2"
            type="single"
            size="sm"
            spacing={1}
            aria-label="Transcript view"
            value={view}
            onValueChange={(next) => {
              if (next === "transcript" || next === "details") view = next;
            }}
          >
            <ToggleGroup.Item value="transcript">Transcript</ToggleGroup.Item>
            <ToggleGroup.Item value="details">Details</ToggleGroup.Item>
          </ToggleGroup.Root>
        {/if}
      {/snippet}
    </PaneHeader>

    <section
      class="flex min-h-0 min-w-0 flex-1 flex-col"
      aria-label="Transcript history"
    >
      {#if selected && view === "details"}
        <section
          class="flex h-full min-h-0 min-w-0 flex-col"
          aria-label="Selected transcription details"
        >
          <div class="flex min-h-0 w-full max-w-3xl flex-1 flex-col">
            {#key selected.id}<HistoryDetails entry={selected} embedded />{/key}
          </div>
        </section>
      {:else if selected}
        <section
          class="flex h-full min-h-0 min-w-0 flex-col"
          aria-label="Selected transcript"
        >
          {#key selected.id}
            <HistoryList
              entries={[selected]}
              reader
              onCopy={(id) => session.history.copyHistoryEntry(id)}
              onCopyVersion={(id, version) =>
                session.history.copyHistoryEntryVersion(id, version)}
              onDelete={(id) => session.history.deleteHistoryEntry(id)}
              ttsEnabled={settings?.textToSpeech.enabled ?? false}
              ttsAvailable={!session.voiceActive &&
                !session.fileWorking &&
                session.speech.canListen}
              ttsPending={session.speech.listening ?? undefined}
              ttsStatus={session.speech.status}
              onListen={(id, version) =>
                session.speech.listenHistoryEntry(id, version)}
            />
          {/key}
        </section>
      {:else}
        <div class="flex min-h-0 flex-1 flex-col overflow-y-auto">
          {#snippet emptyActions()}
            {#if !enabled}
              <TurnOnHistory editor={session.editor} />
            {:else if filtered}
              <Button
                variant="outline"
                size="sm"
                onclick={() => {
                  query = "";
                  source = "all";
                }}>Reset filters</Button
              >
            {/if}
          {/snippet}
          <EmptyState
            actions={!enabled || filtered ? emptyActions : undefined}
            icon={HistoryIcon}
            title={!enabled
              ? "History is off"
              : filtered && retained.length
                ? "No matching transcripts"
                : "No transcripts yet"}
            description={!enabled
              ? "Keeps your recent transcripts until you quit. Nothing is saved to disk."
              : filtered && retained.length
                ? "Try another search or show all sources."
                : "Completed transcripts appear here and are kept in memory until you quit."}
          />
        </div>
      {/if}
    </section>
  </div>
</div>

<ActionDialog
  open={asking !== null}
  busy={clearing}
  icon={Trash2Icon}
  tone="danger"
  title={asking === "off" ? "Turn off history?" : "Clear history?"}
  description={`This removes ${retained.length === 1 ? "the transcript" : `all ${retained.length} transcripts`} kept here. ${retained.length === 1 ? "It" : "They"} cannot be brought back.`}
  error={session.messages.error}
  ondismiss={() => (asking = null)}
>
  {#snippet actions()}
    <Button
      variant="outline"
      disabled={clearing}
      data-dialog-initial-focus
      onclick={() => (asking = null)}>Cancel</Button
    >
    <Button
      variant="destructive"
      disabled={clearing}
      onclick={() => void drop()}
      >{asking === "off" ? "Turn off and clear" : "Clear history"}</Button
    >
  {/snippet}
</ActionDialog>
