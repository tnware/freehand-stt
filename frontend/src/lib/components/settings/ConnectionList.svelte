<script lang="ts">
  import type { InstanceStatus } from "$bindings/managedruntime";
  import { type Catalog, type Connection } from "$bindings/savedconnection";
  import ProviderIcon from "$lib/components/ProviderIcon.svelte";
  import SidebarHeader from "$lib/components/shell/SidebarHeader.svelte";
  import { Button } from "$lib/components/ui/button";
  import { Input } from "$lib/components/ui/input";
  import {
    connectionTargetLabel,
    connectionProvider,
    connectionMatches,
    connectionWorkflows,
  } from "$lib/utils/connectionChoices";
  import SearchIcon from "@lucide/svelte/icons/search";
  import PlusIcon from "@lucide/svelte/icons/plus";
  let {
    catalog,
    instances = [],
    selected = "",
    busy = false,
    onSelect,
    onAdd,
  }: {
    catalog: Catalog;
    instances?: InstanceStatus[];
    selected?: string;
    busy?: boolean;
    onSelect: (connection: Connection) => void;
    onAdd: () => void;
  } = $props();
  let query = $state("");
  // Local models have their own page; listing them here too offered two places
  // to manage one thing.
  const servers = $derived(
    (catalog.entries ?? []).filter((entry) => !entry.builtIn),
  );
  const entries = $derived(
    servers
      .filter((c) => connectionMatches(c, query, instances))
      .sort((a, b) => a.name.localeCompare(b.name)),
  );
</script>

<div
  class="flex h-full min-h-0 min-w-0 flex-col border-r border-hairline"
>
    <SidebarHeader title="Servers">
      {#snippet actions()}
        <Button
          variant="ghost"
          size="xs"
          class="size-6 p-0"
          aria-label="Add server"
          title="Add server"
          disabled={busy}
          onclick={() => {
            query = "";
            onAdd();
          }}><PlusIcon class="size-3.5" /></Button
        >
      {/snippet}
    </SidebarHeader>
  <div
    class="flex shrink-0 flex-wrap items-center gap-2 border-b border-hairline px-3 py-2"
  >
    <div class="relative min-w-0 flex-1">
      <SearchIcon
        class="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden="true"
      />
      <Input
        aria-label="Search servers"
        placeholder="Search servers…"
        bind:value={query}
        onkeydown={(event) => {
          if (event.key === "Escape" && query) {
            event.preventDefault();
            event.stopPropagation();
            query = "";
          }
        }}
        class="pl-8 pr-2"
      />
    </div>
  </div>
  <nav
    aria-label="Saved servers"
    class="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain"
  >
    {#each entries as connection (connection.id)}
      {const active = $derived(connectionWorkflows.filter(
        (role) => catalog.selected?.[role.id] === connection.id,
      ))}
      {const usedBy = $derived(active.map((role) => role.label).join(", "))}
      {const endpoint = $derived(connectionTargetLabel(connection, instances))}
      <button
        type="button"
        disabled={busy}
        aria-current={connection.id === selected ? "true" : undefined}
        onclick={() => onSelect(connection)}
        class={`connection-row flex min-h-[60px] w-full flex-col items-stretch gap-0.5 border-b border-l-2 border-b-hairline py-1.5 pr-3 pl-2.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:opacity-50 ${connection.id === selected ? "border-l-primary bg-accent-wash-strong" : "border-l-transparent hover:bg-subtle-fill-hover"}`}
      >
        <span class="flex min-w-0 flex-1 items-center gap-2.5">
          <ProviderIcon
            profile={connectionProvider(connection, instances)}
            size={16}
          />
          <span
            class="min-w-0 truncate text-[13px] text-foreground"
            title={connection.name}>{connection.name}</span
          >
        </span>
        <span
          class="truncate pl-[26px] font-mono text-2xs text-secondary-foreground"
          title={endpoint}>{endpoint}</span
        >
        <span
          class="pl-[26px] text-xs leading-relaxed break-words text-muted-foreground"
        >
          {usedBy ? `Used for ${usedBy}` : "Not in use"}
        </span>
      </button>
    {:else}
      <div class="space-y-3 px-3 py-4">
        <p class="content-meta" role="status">
          {query
            ? "No matching servers."
            : "No servers yet. Add your own, or an online provider."}
        </p>
        {#if query}<Button
            variant="outline"
            size="xs"
            disabled={busy}
            onclick={() => (query = "")}>Clear search</Button
          >{/if}
      </div>
    {/each}
  </nav>
  <p
    class="shrink-0 border-t border-hairline px-3 py-2 text-xs text-muted-foreground"
    role="status"
  >
    {#if query}{entries.length} of
    {/if}{servers.length}
    {servers.length === 1 ? "server" : "servers"}
  </p>
</div>
