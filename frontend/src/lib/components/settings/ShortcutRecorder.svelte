<script lang="ts">
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import RotateCcwIcon from "@lucide/svelte/icons/rotate-ccw";
  import XIcon from "@lucide/svelte/icons/x";
  import { Button } from "$lib/components/ui/button";
  import ShortcutKeys from "$lib/components/common/ShortcutKeys.svelte";
  import { getContext, untrack } from "svelte";
  import {
    SETTINGS_VALIDATION,
    type SettingsValidationContext,
  } from "$lib/utils/settingsValidation";
  import type { ShortcutFeedback } from "$lib/stores/shortcutCapture.svelte";

  let {
    id,
    platform = "windows",
    title,
    description,
    requirement,
    value,
    preview = "",
    capturing = false,
    disabled = false,
    captureUnavailable = false,
    clearable = false,
    restorable = false,
    feedback = null,
    onRecord,
    onCancel,
    onClear,
    onRestore,
  }: {
    id: string;
    platform?: string;
    title: string;
    description: string;
    requirement: string;
    value: string;
    preview?: string;
    capturing?: boolean;
    disabled?: boolean;
    captureUnavailable?: boolean;
    clearable?: boolean;
    restorable?: boolean;
    feedback?: ShortcutFeedback | null;
    onRecord: () => void;
    onCancel: () => void;
    onClear?: () => void;
    onRestore: () => void;
  } = $props();

  const validation = getContext<SettingsValidationContext | undefined>(
    SETTINGS_VALIDATION,
  );
  // A refused save outranks "Captured", which is no longer the news.
  const issue = $derived(
    validation?.issue?.control === id ? validation.issue : null,
  );
  $effect(() => {
    if (issue) return untrack(() => validation?.showAtField());
  });
  const shown = $derived<ShortcutFeedback | null>(
    issue ? { state: "error", message: issue.message } : feedback,
  );
  function change(action?: () => void) {
    if (issue) validation?.clear();
    action?.();
  }

  const displayedValue = $derived(capturing ? preview : value);
  const feedbackTone = $derived(
    shown?.state === "error"
      ? "text-destructive"
      : shown?.state === "captured" || shown?.state === "saved"
        ? "text-success"
        : "text-muted-foreground",
  );
</script>

<div
  class={["shortcut-row", { capturing }]}
  aria-busy={capturing}
  role="group"
  aria-labelledby={`${id}-title`}
  aria-describedby={`${id}-description`}
>
  <div class="form-row" data-shape="field">
    <div class="form-caption min-w-0">
      <p id={`${id}-title`} class="form-label">{title}</p>
      <p id={`${id}-description`} class="form-help">{description}</p>
    </div>
    <div class="form-control">
      <div {id} class="mr-auto min-w-0" aria-live="polite">
        <ShortcutKeys
          {platform}
          value={displayedValue}
          label={`${title} shortcut`}
          emptyLabel={capturing ? "Press keys…" : "Not set"}
        />
      </div>
      {#if restorable && !capturing}
        <Button
          variant="ghost"
          size="icon-sm"
          onclick={() => change(onRestore)}
          {disabled}
          aria-label={`Restore recommended ${title} shortcut`}
          title="Restore recommended shortcut"
        >
          <RotateCcwIcon />
        </Button>
      {/if}
      {#if clearable && value && !capturing}
        <Button
          variant="ghost"
          size="icon-sm"
          onclick={() => change(onClear)}
          {disabled}
          aria-label={`Clear ${title} shortcut`}
          title="Clear shortcut"
        >
          <XIcon />
        </Button>
      {/if}
      <Button
        variant="outline"
        size="sm"
        onclick={capturing ? onCancel : () => change(onRecord)}
        disabled={disabled || (!capturing && captureUnavailable)}
        aria-label={capturing ? "Cancel capture" : `Record ${title} shortcut`}
        aria-describedby={`${id}-requirement`}
      >
        {#if capturing}
          <LoaderCircleIcon class="animate-spin motion-reduce:animate-none" />
          Cancel
        {:else}
          {value ? "Change" : "Set"}
        {/if}
      </Button>
    </div>
  </div>
  <!-- The rules matter while choosing keys; they are not a fact to read daily. -->
  <p
    id={`${id}-requirement`}
    class={capturing ? "form-note pt-0" : "sr-only"}
  >
    {requirement}
  </p>
  <div class="text-xs font-medium" aria-live="polite" aria-atomic="true">
    {#if capturing}
      <p class="pb-3 text-accent-text" role="status">
        Listening. Press Escape to cancel; these keys will not trigger anything.
      </p>
    {:else if shown}
      <p
        class={`pb-3 ${feedbackTone}`}
        role={shown.state === "error" ? "alert" : "status"}
      >
        {shown.message}
      </p>
    {/if}
  </div>
</div>
