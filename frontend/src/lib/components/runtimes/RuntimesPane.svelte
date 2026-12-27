<script lang="ts">
  import type { WorkflowPane } from "$lib/panes";
  import {
    localSetupOptions,
    localUpdatePlan,
    providerTask,
    type LocalSetupTask,
  } from "$lib/utils/localSetupPlan";
  import RefreshCwIcon from "@lucide/svelte/icons/refresh-cw";
  import RuntimeStatus from "$lib/components/common/RuntimeStatus.svelte";
  import CpuIcon from "@lucide/svelte/icons/cpu";
  import PaneHeader from "$lib/components/home/PaneHeader.svelte";
  import SidebarHeader from "$lib/components/shell/SidebarHeader.svelte";
  import SidebarContribution from "$lib/components/shell/SidebarContribution.svelte";
  import { getWorkbenchLayout } from "$lib/workbench-layout.svelte";
  import ProviderIcon from "$lib/components/ProviderIcon.svelte";
  import RuntimeDetail from "./RuntimeDetail.svelte";
  import { Button } from "$lib/components/ui/button";
  import { runtimePresentation } from "$lib/utils/managedRuntime";
  import { runtimePurpose } from "$lib/utils/runtimeSidebar";
  import type { Session } from "$lib/stores/session.svelte";

  let {
    session,
    onOpenConnections,
    workflow = "voice",
    onOpenTask,
    workBusy = false,
  }: {
    session: Session;
    onOpenConnections: () => void;
    workflow?: WorkflowPane;
    onOpenTask: (task: LocalSetupTask) => void;
    workBusy?: boolean;
  } = $props();
  const workbench = getWorkbenchLayout();
  const uid = $props.id();

  const runtime = $derived(session.runtime);
  let selected = $state("");
  let recoveryID = $state("");

  const task = $derived<LocalSetupTask>(
    workflow === "file" ? "file" : "voice",
  );
  const recommended = $derived(
    localSetupOptions(runtime.providers, "voice")[0]?.provider.id,
  );
  // The engine to start with leads; the rest keep their catalog order.
  const providers = $derived(
    runtime.providers.toSorted(
      (a, b) =>
        Number(b.id === recommended) - Number(a.id === recommended),
    ),
  );
  const rows = $derived(
    providers.map((entry) => {
      const installations = runtime.instances
        .filter((item) => item.instance.provider === entry.id)
        .toSorted((a, b) => a.instance.id.localeCompare(b.instance.id));
      const instance =
        installations.find((item) => item.instance.id === recoveryID) ??
        installations[0];
      const id = instance?.instance.id ?? entry.id;
      const view = runtimePresentation(
        instance?.status,
        undefined,
        runtime.pendingFor(id),
      );
      return {
        entry,
        instance,
        view,
        problem: runtime.errorFor(id) || view.error,
        update: !!localUpdatePlan(entry, instance, null),
        model: entry.models?.find(
          (model) => model.id === instance?.instance.model,
        )?.name,
      };
    }),
  );

  // Land on something real: a running runtime first, then anything installed,
  // then the engine recommended for speech on this computer.
  const active = $derived(
    rows.find((row) => row.entry.id === selected)?.entry.id ||
      rows.find((row) => row.instance?.status.state === "running")?.entry.id ||
      rows.find((row) => row.instance)?.entry.id ||
      recommended ||
      rows[0]?.entry.id ||
      "",
  );

  // Retain that selection: stopping one provider must not move the user to
  // another provider that happens to still be running.
  $effect(() => {
    const requestedID = workbench?.runtimeInstanceID;
    const requestedProviderID = workbench?.runtimeProviderID;
    if (runtime.loading && (requestedID || requestedProviderID)) return;
    if (requestedID) {
      if (runtime.loading) return;
      const requested = runtime.statusFor(requestedID);
      workbench.runtimeInstanceID = "";
      if (
        requested &&
        rows.some((row) => row.entry.id === requested.instance.provider)
      ) {
        // A provider hint accompanying an exact installation is part of the
        // same request, not a second request to select the first installation.
        workbench.runtimeProviderID = "";
        selected = requested.instance.provider;
        recoveryID = requestedID;
        return;
      }
    }
    const requestedProvider = workbench?.runtimeProviderID;
    if (requestedProvider) {
      if (runtime.loading) return;
      workbench.runtimeProviderID = "";
      if (rows.some((row) => row.entry.id === requestedProvider)) {
        selected = requestedProvider;
        recoveryID = "";
        return;
      }
    }
    if (selected !== active) selected = active;
  });
  const current = $derived(rows.find((row) => row.entry.id === active));
  const providerRows = $derived(
    runtime.instances
      .filter((row) => row.instance.provider === active)
      .toSorted((a, b) => a.instance.id.localeCompare(b.instance.id)),
  );
  const currentInstance = $derived(
    providerRows.find((row) => row.instance.id === recoveryID) ??
      providerRows[0],
  );
</script>

<!--
  The runtime inventory is a place of its own, not a section three clicks deep
  in configuration. The sidebar is the inventory and what this machine can
  actually run; the body is whichever runtime you picked.
-->
<div class="flex min-h-0 min-w-0 flex-1">
  <SidebarContribution id="runtimes">
    <div
      class="flex min-h-0 shrink-0 flex-col overflow-y-auto border-r border-hairline bg-layer-fill {workbench
        ? 'h-full w-full'
        : 'w-[168px] min-[760px]:w-[252px]'}"
    >
      <SidebarHeader title="Local models">
        {#snippet actions()}
          <Button
            variant="ghost"
            size="xs"
            class="size-6 rounded-sm p-0"
            disabled={runtime.loading}
            aria-label="Refresh inventory"
            title="Refresh inventory"
            onclick={() => void runtime.load()}
            ><RefreshCwIcon
              class="size-3.5 {runtime.loading ? 'animate-spin' : ''}"
            /></Button
          >
        {/snippet}
      </SidebarHeader>

      <div
        class="flex flex-col py-1.5"
        role="group"
        aria-label="Runtime inventory"
      >
        {#each rows as row (row.entry.id)}
          {const on = $derived(row.entry.id === active)}
          <div
            class="border-l-2 transition-colors {on
              ? 'border-primary bg-accent-wash-strong'
              : 'border-transparent hover:bg-subtle-fill-hover'}"
          >
          <button
            type="button"
            aria-pressed={on}
            aria-describedby={row.problem
              ? `${uid}-${row.entry.id}-error`
              : undefined}
            class="flex min-h-11 w-full items-center gap-2.5 py-1.5 pl-2.5 pr-3 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
            onclick={() => {
                    selected = row.entry.id;
              recoveryID = "";
              if (workbench?.compact.current && workbench.compactPrimaryOpen)
                workbench.closePrimary();
            }}
          >
            <span
              class="flex size-6 shrink-0 items-center justify-center rounded-sm bg-subtle-fill-hover"
            >
              <ProviderIcon profile={row.entry.id} size={14} />
            </span>
            <span class="min-w-0 flex-1">
              <span
                class="block truncate text-[13px] {on
                  ? 'text-foreground'
                  : 'text-secondary-foreground'}">{row.entry.name}</span
              >
              <span
                class="block break-words text-xs text-ink-quiet [overflow-wrap:anywhere]"
              >
                {runtimePurpose(row.entry)}
              </span>
              {#if row.model}<span
                  class="block break-words text-xs text-ink-quiet [overflow-wrap:anywhere]"
                  >{row.model}</span
                >{:else if row.entry.id === recommended}<span
                  class="block text-xs text-ink-quiet"
                  >Recommended for this computer</span
                >{/if}
              <span class="mt-0.5 block">
                <RuntimeStatus
                  view={row.view}
                  problem={row.problem}
                  label={row.instance
                    ? row.view.label
                    : row.entry.supported
                      ? "Not installed"
                      : "Unavailable"}
                />
                {#if row.update}<span class="block text-xs text-accent-text"
                    >Update available</span
                  >{/if}
              </span>
            </span>
          </button>
          {#if row.problem}<p
              id={`${uid}-${row.entry.id}-error`}
              class="break-words pb-2 pl-11 pr-3 text-xs leading-relaxed text-destructive"
            >
              {row.problem}
            </p>{/if}
          </div>
        {/each}
        {#if !rows.length}
          <p class="px-3 py-3 text-xs text-muted-foreground" role="status">
            {runtime.loading
              ? "Reading the inventory…"
              : "No local models are available for this computer."}
          </p>
        {/if}
      </div>
      {#if runtime.error}
        <p
          class="break-words px-3 py-3 text-[12px] text-destructive"
          role="alert"
        >
          {runtime.error}
        </p>
      {/if}

    </div>
  </SidebarContribution>

  {#if current}
    <div class="flex min-h-0 min-w-0 flex-1 flex-col">
      {#snippet recoveryNotice()}
        {#if providerRows.length > 1}
          <div
            class="space-y-2 border-b border-warning/30 bg-warning/10 px-3 py-3"
          >
            <p class="text-[12px] text-secondary-foreground" role="status">
              Multiple saved installations need review. Reassign their
              Connections and remove unwanted files before deleting duplicate
              entries. Nothing is removed automatically.
            </p>
            <div class="flex flex-wrap gap-1.5">
              {#each providerRows as duplicate (duplicate.instance.id)}
                <Button
                  variant="outline"
                  size="xs"
                  aria-pressed={currentInstance?.instance.id ===
                    duplicate.instance.id}
                  onclick={() => {
                                      recoveryID = duplicate.instance.id;
                    if (
                      workbench?.compact.current &&
                      workbench.compactPrimaryOpen
                    )
                      workbench.closePrimary();
                  }}>{duplicate.instance.name} · {duplicate.instance.id}</Button
                >
              {/each}
            </div>
          </div>
        {/if}
      {/snippet}
      {#key `${current.entry.id}/${currentInstance?.instance.id ?? ""}`}
        <RuntimeDetail
          {session}
          row={currentInstance}
          entry={current.entry}
          locked={workBusy || session.editor.saving || runtime.loading}
          {workBusy}
          {onOpenConnections}
          notice={recoveryNotice}
          task={providerTask(current.entry, task)}
          {onOpenTask}
        />
      {/key}
    </div>
  {:else}
    <div class="flex min-h-0 min-w-0 flex-1 flex-col">
      <PaneHeader title="Local models" icon={CpuIcon} />
      <div
        class="flex min-h-0 min-w-0 flex-1 items-center justify-center overflow-y-auto p-5"
      >
        <div class="max-w-sm space-y-3">
          <p class="content-section-title" role="status">
            {runtime.loading
              ? "Reading local models…"
              : runtime.error
                ? "Local models could not be read"
                : "No local models for this computer"}
          </p>
          <p class="content-meta">
            {runtime.loading
              ? "Checking what this computer can run."
              : runtime.error
                ? "Refresh the inventory to try again."
                : "Freehand cannot run models on this computer. Add a speech server instead."}
          </p>
          {#if !runtime.loading}
            <Button
              variant="outline"
              size="xs"
              onclick={runtime.error
                ? () => void runtime.load()
                : onOpenConnections}
            >
              {runtime.error ? "Try again" : "Add a server"}
            </Button>
          {/if}
        </div>
      </div>
    </div>
  {/if}
</div>
