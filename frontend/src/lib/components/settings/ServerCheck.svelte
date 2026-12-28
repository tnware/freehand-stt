<script lang="ts">
  import RefreshCwIcon from "@lucide/svelte/icons/refresh-cw";
  import ButtonIcon from "$lib/components/ui/button/ButtonIcon.svelte";
  import { Button } from "$lib/components/ui/button";
  import StatusBadge from "$lib/components/common/StatusBadge.svelte";
  import type { SettingsEditor } from "$lib/stores/editor.svelte";
  import {
    connectionCancelled,
    connectionDescription,
    connectionStatusLabel,
    connectionSucceeded,
  } from "$lib/utils/connection";

  let {
    editor,
    id,
    disabled = false,
  }: {
    editor: SettingsEditor;
    /** The saved server this is about. */
    id: string;
    disabled?: boolean;
  } = $props();

  const result = $derived(editor.checks.result(id));
  const status = $derived(editor.checks.status(id));
  const busy = $derived(status === "loading");
  const server = $derived(
    editor.applied?.savedConnections.entries?.find((entry) => entry.id === id),
  );
  const facts = $derived(
    result
      ? [
          result.httpStatus ? `HTTP ${result.httpStatus}` : "",
          result.latencyMilliseconds > 0
            ? `${result.latencyMilliseconds.toLocaleString()} ms`
            : "",
          result.serverVersion ? `Version ${result.serverVersion}` : "",
          result.modelIDs?.length
            ? `${result.modelIDs.length} ${result.modelIDs.length === 1 ? "model" : "models"} listed`
            : "",
        ].filter(Boolean)
      : [],
  );
</script>

<section
  class="flex flex-wrap items-start justify-between gap-3 py-3 [overflow-wrap:anywhere]"
  aria-label="Server check"
>
  <div class="min-w-0 flex-1 basis-64 space-y-1.5" role="status">
    {#if busy}
      <StatusBadge>Checking…</StatusBadge>
    {:else if result}
      <StatusBadge
        dot
        tone={connectionCancelled(result)
          ? "neutral"
          : connectionSucceeded(result)
            ? "success"
            : "danger"}
      >
        {connectionStatusLabel(result)}
      </StatusBadge>
      <p class="content-meta">
        {connectionDescription(
          result,
          editor.applied?.platform,
          server?.hasCredential,
        )}
      </p>
      {#if facts.length}<p class="content-meta">{facts.join(" · ")}</p>{/if}
    {:else if status === "failed"}
      <StatusBadge tone="danger" dot>Could not check</StatusBadge>
      <p class="content-meta">The check did not finish. Try again.</p>
    {:else}
      <StatusBadge>Not checked yet</StatusBadge>
      <p class="content-meta">
        A check asks the server what it offers. It sends no audio or text.
      </p>
    {/if}
  </div>
  <Button
    variant="outline"
    size="sm"
    disabled={busy || disabled || !server || editor.saving}
    onclick={() => void editor.checks.check(id)}
  >
    <ButtonIcon icon={RefreshCwIcon} {busy} />
    {result || status === "failed" ? "Check again" : "Check server"}
  </Button>
</section>
