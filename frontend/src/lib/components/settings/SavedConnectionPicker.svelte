<script lang="ts">
  import type { InstanceStatus } from "$bindings/managedruntime";
  import {
    type Catalog,
    type Change,
    type Purpose,
  } from "$bindings/savedconnection";
  import { connectionTargetLabel } from "$lib/utils/connectionChoices";
  import ConnectionSelect from "$lib/components/settings/ConnectionSelect.svelte";
  import { Button } from "$lib/components/ui/button";
  let {
    catalog,
    runtimeInstances,
    purpose,
    dirty,
    busy,
    inactive = false,
    onChange,
    onManage,
    onBrowse,
    onAdd,
  }: {
    catalog: Catalog;
    runtimeInstances: InstanceStatus[];
    purpose: Purpose;
    dirty: boolean;
    busy: boolean;
    inactive?: boolean;
    onChange: (change: Change) => Promise<boolean>;
    onManage: () => void;
    onBrowse: () => void;
    onAdd: () => void;
  } = $props();
  const entries = $derived(
    (catalog.entries ?? []).filter(
      (c) => c.uses?.includes(purpose) || c.id === catalog.selected?.[purpose],
    ),
  );
  const selected = $derived(
    entries.find((c) => c.id === catalog.selected?.[purpose]),
  );
</script>

<section
  class="settings-group"
  aria-label={inactive ? "Saved server" : "What this uses"}
>
  <div class="form-row" data-shape="field">
    <div class="form-caption min-w-0">
      <label for={`saved-connection-${purpose}`} class="form-label"
        >Runs on</label
      >
      <p
        class="form-help"
        title={selected
          ? connectionTargetLabel(selected, runtimeInstances)
          : undefined}
      >
        {#if dirty}Save or discard your edits before switching.
        {:else if selected}{connectionTargetLabel(selected, runtimeInstances)}
        {:else if entries.length}Choose a server or a local model.
        {:else}Add a server, or set up a local model.{/if}
      </p>
    </div>
    <div class="form-control">
      <ConnectionSelect
        id={`saved-connection-${purpose}`}
        {catalog}
        {runtimeInstances}
        {purpose}
        disabled={busy}
        {onChange}
        {onAdd}
        onManage={onBrowse}
      />
      {#if !selected?.builtIn}<Button
        variant="outline"
        size="sm"
        disabled={busy}
        aria-label={selected ? "Edit server" : "Add server"}
        onclick={selected ? onManage : onAdd}
        >{selected ? "Edit" : "Add"}</Button
      >{/if}
    </div>
  </div>
</section>
