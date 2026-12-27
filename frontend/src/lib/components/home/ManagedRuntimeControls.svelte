<script lang="ts">
  import type { ManagedRuntimeState } from "$lib/stores/managed-runtime.svelte";
  import {
    runtimeModelsDownloaded,
    runtimePresentation,
  } from "$lib/utils/managedRuntime";
  import { Role } from "$bindings/compatibility";
  import { getWorkbenchLayout } from "$lib/workbench-layout.svelte";
  import { Button } from "$lib/components/ui/button";
  import PlayIcon from "@lucide/svelte/icons/play";
  import RuntimeStatus from "$lib/components/common/RuntimeStatus.svelte";

  let {
    runtime,
    instanceID,
    disabled = false,
    workBusy = false,
    onManage,
    role,
  }: {
    runtime: ManagedRuntimeState;
    instanceID: string;
    disabled?: boolean;
    workBusy?: boolean;
    onManage: () => void;
    role?: Role;
  } = $props();
  const layout = getWorkbenchLayout();
  let now = $state(Date.now());
  $effect(() => {
    if (status?.state !== "starting") return;
    const timer = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(timer);
  });
  const row = $derived(runtime.statusFor(instanceID));
  const status = $derived(row?.status);
  const pending = $derived(runtime.pendingFor(instanceID));
  const view = $derived(runtimePresentation(status, now, pending));
  const operating = $derived(runtime.isBusy(instanceID));
  const running = $derived(status?.state === "running");
  const selectedID = $derived(
    (role === Role.Speech ? row?.instance.speechModel : row?.instance.model) ??
      "",
  );
  const model = $derived(
    [...(status?.models ?? []), ...runtime.providers.flatMap((p) => p.models ?? [])].find(
      (entry) => entry.id === selectedID,
    )?.name ||
      selectedID ||
      "Not chosen",
  );
  const startable = $derived(
    !running &&
      view.installed &&
      !!row &&
      !!selectedID &&
      runtimeModelsDownloaded(row.instance, status?.models ?? []),
  );
  const problem = $derived(
    runtime.errorFor(instanceID) || view.error || (!row ? runtime.error : ""),
  );

  function manage() {
    if (layout) layout.runtimeInstanceID = instanceID;
    onManage();
  }
</script>

<!-- One row: which model, and whether it is ready. Everything else about a local
     model lives on its own page, reached from here. -->
<div class="form-row" data-shape="inline" role="group" aria-label="Local model">
  <div class="form-caption min-w-0">
    <span class="form-label">Model</span>
    <p class="mt-0.5 break-words text-[13px] text-secondary-foreground">
      {model}
    </p>
    <p
      class="mt-1 flex min-w-0 items-start gap-1.5 text-xs leading-relaxed"
      role="status"
      aria-label="Local model status"
    >
      <RuntimeStatus
        {view}
        label={!row && runtime.loading ? "Checking" : view.label}
        {problem}
        loading={!row && runtime.loading}
      />
    </p>
    {#if view.startup}<p class="form-help">{view.startup}</p>{/if}
    {#if problem}<p class="break-words text-xs text-destructive" role="alert">
        {problem}
      </p>{/if}
  </div>
  <div class="form-control">
    {#if operating}<Button
        variant="outline"
        size="sm"
        disabled={disabled || pending === "Cancelling"}
        onclick={() => void runtime.cancel(instanceID)}>Cancel</Button
      >{:else if startable}<Button
        size="sm"
        disabled={disabled ||
          workBusy ||
          runtime.loading ||
          !status?.supported}
        onclick={() => void runtime.run(instanceID, "Start")}
        ><PlayIcon />Start it</Button
      >{/if}
    <Button variant="outline" size="sm" onclick={manage}
      >{selectedID && (view.installed || operating || !status)
        ? "Change"
        : "Set up"}</Button
    >
  </div>
</div>
