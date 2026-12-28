<script lang="ts">
  import RuntimeStatus from "$lib/components/common/RuntimeStatus.svelte";
  import StatusIndicator from "$lib/components/common/StatusIndicator.svelte";
  import ProviderIcon from "$lib/components/ProviderIcon.svelte";
  import { Button } from "$lib/components/ui/button";
  import StatusBadge from "$lib/components/common/StatusBadge.svelte";
  import {
    connectionCancelled,
    connectionDescription,
    connectionStatusLabel,
    connectionSucceeded,
    type TaskConnectionDetails,
  } from "$lib/utils/connection";
  let {
    details,
    requestFailure = "",
    disabled = false,
    onCheck,
    onEdit,
    onSettings,
  }: {
    details: TaskConnectionDetails;
    /** Why the last real request failed; a passing check does not clear it. */
    requestFailure?: string;
    disabled?: boolean;
    onCheck: () => void;
    onEdit: () => void;
    onSettings: () => void;
  } = $props();
  const current = $derived(
    !details.busy && details.runtime?.ready !== false
      ? details.result
      : null,
  );
</script>

<div class="space-y-4">
  <div class="space-y-1">
    <h2 class="content-title">{details.task}</h2>
    <p class="content-meta">What this uses</p>
  </div>
  {#if details.selected}
    <div class="content-summary flex items-start gap-3">
      <ProviderIcon profile={details.selected.details.compatibilityProfile} />
      <div class="min-w-0 space-y-1">
        <p class="content-value break-words">{details.selected.name}</p>
        <p class="break-all text-xs text-muted-foreground">{details.host}</p>
        {#if details.model}<p
            class="break-all font-mono text-xs text-secondary-foreground"
          >
            {details.model}
          </p>{/if}
      </div>
    </div>
  {/if}
  {#if requestFailure}<p class="text-[13px] text-destructive" role="alert">
      {requestFailure}
    </p>{/if}
  <div class="space-y-2 text-[13px]" role="status" aria-live="polite">
    {#if details.loading}<p>Loading settings…</p>
    {:else if !details.enabled}<StatusBadge>Text to speech is off.</StatusBadge>
      <p class="text-xs text-muted-foreground">
        Enable it in Speech settings when you want to generate audio.
      </p>
    {:else if !details.selected}<StatusBadge tone="warning"
        >Not set up.</StatusBadge
      >
      <p class="text-xs text-muted-foreground">
        Choose a server or a local model for it.
      </p>
    {:else if details.runtime && !details.runtime.ready}
      <RuntimeStatus
        view={details.runtime.presentation}
        label={details.runtime.label}
        badge
      />
      <p class="text-xs text-muted-foreground">{details.runtime.detail}</p>
    {:else if details.busy}<p
        class="flex items-center gap-1.5 text-accent-text"
      >
        <StatusIndicator tone="accent" busy />Checking…
      </p>
    {:else if current}
      <StatusBadge
        tone={connectionCancelled(current)
          ? "neutral"
          : connectionSucceeded(current)
            ? "success"
            : "danger"}
        dot
      >
        {connectionStatusLabel(current)}
      </StatusBadge>
      <p class="text-xs leading-relaxed text-muted-foreground">
        {connectionDescription(
          current,
          details.platform,
          details.selected.hasCredential,
        )}
      </p>
    {:else}<StatusBadge>Not checked yet.</StatusBadge>
      <p class="text-xs text-muted-foreground">
        A check asks the server what it offers. It sends no audio or text.
      </p>{/if}
  </div>
  <div class="flex flex-wrap gap-2">
    {#if !details.enabled}
      <Button
        size="sm"
        disabled={disabled || details.loading}
        onclick={onSettings}>Speech settings</Button
      >
    {:else if details.selected}
      <Button
        variant="soft"
        size="sm"
        disabled={disabled ||
          details.loading ||
          details.busy ||
          details.runtime?.ready === false ||
          !details.selected}
        onclick={onCheck}
      >
        {details.busy
          ? "Checking…"
          : details.result
            ? "Check again"
            : "Check now"}
      </Button>
    {/if}
    <Button
      variant={!details.selected && details.enabled ? "default" : "outline"}
      size="sm"
      disabled={disabled || details.loading || details.busy}
      onclick={onEdit}
      >{details.selected?.builtIn
        ? "Open Local models"
        : details.selected
          ? "Edit server"
          : "Set up"}</Button
    >
  </div>
</div>
