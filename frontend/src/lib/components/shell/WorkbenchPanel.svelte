<script lang="ts">
  import { getWorkbenchLayout } from "$lib/workbench-layout.svelte";
  import type { Session } from "$lib/stores/session.svelte";
  import HistoryPanel from "$lib/components/home/HistoryPanel.svelte";
  import RuntimeOutputDrawer from "$lib/components/runtimes/RuntimeOutputDrawer.svelte";
  import PanelTabs from "./PanelTabs.svelte";
  import RuntimeOutputTabs from "./RuntimeOutputTabs.svelte";

  let {
    session,
  }: {
    session: Session;
  } = $props();

  const layout = getWorkbenchLayout();
  const uid = $props.id();
  const panelID = `${uid}-content`;
  const outputPanelID = `${uid}-runtime-output`;
  const settings = $derived(session.editor.applied);
  const tabs = $derived([
    {
      id: "recent",
      label: settings?.historyEnabled
        ? `Recent · ${session.history.entries.length}`
        : "Recent",
    },
    { id: "output", label: "Runtime output" },
  ]);
  const instances = $derived(
    [...session.runtime.instances].sort(
      (left, right) =>
        left.instance.name.localeCompare(right.instance.name) ||
        left.instance.id.localeCompare(right.instance.id),
    ),
  );
  const outputRow = $derived(
    instances.find((row) => row.instance.id === layout.outputInstanceID),
  );

  // The initial output target is independent of page navigation. Once chosen,
  // even removal leaves the target explicit until the user selects another.
  $effect(() => {
    if (layout.tab !== "output" || layout.outputInstanceID) return;
    const initial =
      instances.find((row) => row.status.state === "running") ?? instances[0];
    if (initial) layout.outputInstanceID = initial.instance.id;
  });

  function selectTab(value: string) {
    if (value === "recent" || value === "output") layout.tab = value;
  }

  function selectRuntime(id: string) {
    if (session.runtime.statusFor(id)) layout.outputInstanceID = id;
  }
</script>

  <section
    class="flex min-h-0 min-w-0 flex-1 flex-col"
    aria-label="Workbench panel"
  >
    <PanelTabs
      {tabs}
      bind:active={() => layout.tab, selectTab}
      onHide={() => layout.toggleBottom()}
      {panelID}
      label="Workbench panel"
    />
    <div
      id={panelID}
      role="tabpanel"
      aria-label={tabs.find((tab) => tab.id === layout.tab)?.label}
      class="flex min-h-0 min-w-0 flex-1 flex-col"
    >
      {#if layout.tab === "recent"}
        <HistoryPanel
          enabled={settings?.historyEnabled ?? false}
          entries={session.history.entries}
          fileStatus={session.files.status}
          fileHistoryGeneration={session.files.historyGeneration}
          editor={session.editor}
          onCopy={(id) => session.history.copyHistoryEntry(id)}
          onCopyVersion={(id, version) =>
            session.history.copyHistoryEntryVersion(id, version)}
          onDelete={(id) => session.history.deleteHistoryEntry(id)}
          onCopyFile={() => session.files.copyFileTranscript()}
          ttsEnabled={settings?.textToSpeech.enabled ?? false}
          ttsAvailable={!session.voiceActive &&
            !session.fileWorking &&
            session.speech.canListen}
          ttsPending={session.speech.listening ?? undefined}
          ttsStatus={session.speech.status}
          onListen={(id, version) =>
            session.speech.listenHistoryEntry(id, version)}
          onListenFile={() => session.speech.listenFileTranscript()}
        />
      {:else}
        <RuntimeOutputTabs
          {instances}
          selected={layout.outputInstanceID}
          panelID={outputPanelID}
          onSelect={selectRuntime}
        />
        <div
          id={outputPanelID}
          role="tabpanel"
          aria-label={outputRow?.instance.name ?? "Runtime output selection"}
          class="flex min-h-0 min-w-0 flex-1 flex-col"
        >
          {#if outputRow}
            {#key outputRow.instance.id}<RuntimeOutputDrawer
                instanceID={outputRow.instance.id}
              />{/key}
          {:else}
            <p
              class="flex min-h-0 flex-1 items-center justify-center overflow-y-auto px-5 py-3 text-center text-xs text-muted-foreground"
            >
              {layout.outputInstanceID
                ? "This engine is no longer installed. Choose another to see its output."
                : "Set up a local model to see its output."}
            </p>
          {/if}
        </div>
      {/if}
    </div>
  </section>
