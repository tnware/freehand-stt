<script lang="ts">
  import { pickerControl } from "$lib/utils/controlStyles";
  import { cn } from "$lib/utils";
  import * as Picker from "$lib/components/ui/combobox";
  import Settings2Icon from "@lucide/svelte/icons/settings-2";
  import { tick } from "svelte";
  import type { ConnectionManagerRequest } from "$lib/shell-navigation.svelte";
  import type { SettingsEditor } from "$lib/stores/editor.svelte";
  import type { InstanceStatus } from "$bindings/managedruntime";
  import { Combobox } from "bits-ui";
  import {
    Action,
    type Connection,
    type Purpose,
  } from "$bindings/savedconnection";
  import ProviderIcon from "$lib/components/ProviderIcon.svelte";
  import { Button } from "$lib/components/ui/button";
  import {
    connectionTargetLabel,
    connectionProvider,
    connectionMatches,
  } from "$lib/utils/connectionChoices";
  import { connectionCanServe } from "$lib/utils/connectionSetup";
  import CheckIcon from "@lucide/svelte/icons/check";
  import PlusIcon from "@lucide/svelte/icons/plus";
  let {
    editor,
    instances,
    purpose,
    disabled = false,
    onOpenServers,
  }: {
    editor: SettingsEditor;
    instances: InstanceStatus[];
    purpose: Purpose;
    disabled?: boolean;
    onOpenServers: (request: ConnectionManagerRequest) => void;
  } = $props();
  const id = $derived(`runs-on-${purpose}`);
  let open = $state(false),
    query = $state("");
  const settings = $derived(editor.applied!);
  const catalog = $derived(settings.savedConnections);
  const entries = $derived(
    (catalog.entries ?? []).filter(
      (c) => c.uses?.includes(purpose) || c.id === catalog.selected?.[purpose],
    ),
  );
  const selected = $derived(
    entries.find((c) => c.id === catalog.selected?.[purpose]),
  );
  const matches = $derived(
    entries
      .filter((c) => connectionMatches(c, query, instances))
      .sort(
        (a, b) =>
          Number(b.id === selected?.id) - Number(a.id === selected?.id) ||
          a.name.localeCompare(b.name),
      ),
  );
  /** Servers saved for another feature that can do this one too. */
  const others = $derived(
    (catalog.entries ?? [])
      .filter(
        (c) =>
          !entries.includes(c) &&
          connectionCanServe(settings, c, purpose) &&
          connectionMatches(c, query, instances),
      )
      .sort((a, b) => a.name.localeCompare(b.name)),
  );
  const choices = $derived([
    ...[...matches, ...others].map((c) => ({ value: c.id, label: c.name })),
    ...(selected && !query.trim()
      ? [{ value: "none", label: "None selected" }]
      : []),
  ]);
  async function select(value: string) {
    if (disabled) return;
    const next = value === "none" ? "" : value;
    open = false;
    if (next === (selected?.id ?? "")) return;
    const other = others.find((c) => c.id === next);
    if (
      other &&
      !(await editor.changeConnection({
        action: Action.Update,
        id: other.id,
        name: other.name,
        uses: [...(other.uses ?? []), purpose],
        details: other.details,
      }))
    )
      return;
    await editor.changeConnection({
      action: Action.Select,
      purpose,
      id: next,
      name: "",
    });
  }
  async function openServers(create: boolean) {
    open = false;
    await tick();
    document.getElementById(id)?.focus();
    onOpenServers({ id: "", purpose, create });
  }
</script>

{#snippet choice(c: Connection)}
  <Picker.Item value={c.id} label={c.name}>
    <ProviderIcon profile={connectionProvider(c, instances)} size={20} />
    <span class="min-w-0 flex-1">
      <span class="block truncate text-sm font-medium">{c.name}</span><span
        class="block truncate text-xs text-muted-foreground"
      >
        {connectionTargetLabel(c, instances)}
      </span>
    </span>
    {#if c.id === selected?.id}<CheckIcon class="size-4 shrink-0" />{/if}
  </Picker.Item>
{/snippet}

<section class="settings-group" aria-label="What this uses">
  <div class="form-row" data-shape="field">
    <div class="form-caption min-w-0">
      <label for={id} class="form-label">Runs on</label>
      <p
        class="form-help"
        title={selected
          ? connectionTargetLabel(selected, instances)
          : undefined}
      >
        {#if selected}{connectionTargetLabel(selected, instances)}
        {:else if entries.length || others.length}Choose a server or a local
          model.
        {:else}Add a server, or set up a local model.{/if}
      </p>
    </div>
    <div class="form-control">
      {@render picker()}
      {#if !selected?.builtIn}<Button
          variant="outline"
          size="sm"
          {disabled}
          aria-label={selected ? "Edit server" : "Add server"}
          onclick={() =>
            onOpenServers({
              id: selected?.id ?? "",
              purpose,
              create: !selected,
            })}
        >
          {selected ? "Edit" : "Add"}
        </Button>{/if}
    </div>
  </div>
</section>

{#snippet picker()}
  <Combobox.Root
    type="single"
    bind:value={() => selected?.id ?? "none", (next) => void select(next)}
    inputValue={open ? query : (selected?.name ?? "")}
    bind:open
    items={choices}
    allowDeselect={false}
    onOpenChange={(next) => {
      if (!next) query = "";
    }}
    {disabled}
  >
    <div class="relative min-w-0 flex-1">
      {#if selected && !open}<span
          class="pointer-events-none absolute inset-y-0 left-3 flex items-center"
        >
          <ProviderIcon
            profile={connectionProvider(selected, instances)}
            size={16}
          />
        </span>{/if}
      <Combobox.Input
        data-slot="combobox-input"
        {id}
        aria-label="Choose a server or local model"
        placeholder={open ? "Search…" : "Choose or add a server…"}
        class={cn(pickerControl, selected && !open && "pl-9")}
        onclick={() => (open = true)}
        oninput={(event) => {
          query = event.currentTarget.value;
          open = true;
        }}
      >
        {#snippet child({ props })}<input
            {...props}
            value={open ? query : (selected?.name ?? "")}
          />{/snippet}
      </Combobox.Input>
      <Picker.Trigger aria-label="Show choices" />
    </div>
    <Picker.Content>
      {#each matches as c (c.id)}{@render choice(c)}{/each}
      {#if others.length}
        <p class="px-3 pt-2 pb-1 text-xs text-muted-foreground">
          Used for something else
        </p>
        {#each others as c (c.id)}{@render choice(c)}{/each}
      {/if}
      {#if !matches.length && !others.length}<p
          class="px-3 py-4 text-sm text-muted-foreground"
        >
          {query.trim() ? "Nothing matches." : "Nothing set up for this yet."}
        </p>{/if}
      {#if selected && !query.trim()}<Picker.Item
          value="none"
          label="None selected"
          class="mt-1 border-t border-hairline py-2 text-xs text-muted-foreground"
        >
          None selected
        </Picker.Item>{/if}
      {#snippet footer()}
        <Button
          variant="ghost"
          class="w-full justify-start"
          {disabled}
          onclick={() => openServers(true)}
        >
          <PlusIcon />Add server…
        </Button>
        <Button
          variant="ghost"
          class="w-full justify-start"
          {disabled}
          onclick={() => openServers(false)}
        >
          <Settings2Icon />Manage servers…
        </Button>
      {/snippet}
    </Picker.Content>
  </Combobox.Root>
{/snippet}
