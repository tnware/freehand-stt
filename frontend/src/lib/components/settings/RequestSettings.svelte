<script lang="ts">
  import type { Snippet } from "svelte";
  import type { ConnectionResult } from "$lib/state";
  import { CheckStatus } from "$bindings/connection";
  import {
    connectionCancelled,
    connectionStatusLabel,
  } from "$lib/utils/connection";
  import SettingsDisclosure from "./SettingsDisclosure.svelte";
  import ConnectionDiagnostics from "./ConnectionDiagnostics.svelte";

  let {
    connection,
    stale = false,
    busy = false,
    onCheck,
    children,
  }: {
    connection: ConnectionResult | null;
    stale?: boolean;
    busy?: boolean;
    onCheck: () => void;
    children: Snippet;
  } = $props();
  const unreachable = $derived(
    !!connection && !connection.reachable && !connectionCancelled(connection),
  );
  // Name what needs attention; the connection itself may be fine.
  const attention = $derived(
    connection?.checks?.find(
      (check) => check.status === CheckStatus.CheckAttention,
    )?.summary,
  );
  const description = $derived(
    // A changed setting says nothing about the server until it is checked again.
    stale || !(unreachable || attention)
      ? "Timeout and connection check"
      : unreachable
        ? `Timeout · Connection needs attention (${connectionStatusLabel(connection)}).`
        : `Timeout · ${attention}`,
  );
</script>

<SettingsDisclosure title="Request settings" {description}>
  {@render children()}
  {#if connection}
    <div class="py-3">
      <ConnectionDiagnostics result={connection} {stale} {busy} {onCheck} />
    </div>
  {/if}
</SettingsDisclosure>
