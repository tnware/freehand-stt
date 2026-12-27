<script lang="ts">
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import RotateCcwIcon from "@lucide/svelte/icons/rotate-ccw";
  import XIcon from "@lucide/svelte/icons/x";
  import { Button } from "$lib/components/ui/button";
  import ShortcutKeys from "$lib/components/common/ShortcutKeys.svelte";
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

  const displayedValue = $derived(capturing ? preview : value);
  const feedbackTone = $derived(
    feedback?.state === "error"
      ? "text-destructive"
      : feedback?.state === "captured" || feedback?.state === "saved"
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
          onclick={onRestore}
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
          onclick={onClear}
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
        onclick={capturing ? onCancel : onRecord}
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
    {:else if feedback}
      <p
        class={`pb-3 ${feedbackTone}`}
        role={feedback.state === "error" ? "alert" : "status"}
      >
        {feedback.message}
      </p>
    {/if}
  </div>
</div>
