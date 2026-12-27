<script lang="ts">
  import RotateCcwIcon from "@lucide/svelte/icons/rotate-ccw";
  import { Button } from "$lib/components/ui/button";
  import SettingsCard from "./SettingsCard.svelte";
  import * as Field from "$lib/components/ui/field";
  import { Textarea } from "$lib/components/ui/textarea";
  import { lengthNote } from "$lib/utils/settingsValidation";
  import { instructionBytes, instructionError } from "$lib/utils/processingProfiles";

  let {
    value = $bindable(),
    recommended,
    maximumBytes,
    disabled = false,
  }: {
    value: string;
    recommended: string;
    maximumBytes: number;
    disabled?: boolean;
  } = $props();

  const bytes = $derived(instructionBytes(value));
  const error = $derived(instructionError(value, maximumBytes));
  const canRestore = $derived(Boolean(recommended) && value !== recommended);
</script>

<SettingsCard title="Cleanup instruction">
  <div class="py-3">
    <Field.Field data-invalid={Boolean(error)} data-disabled={disabled}>
      <Field.Label for="post-processing-custom-instruction">Instruction</Field.Label>
      <Textarea
        id="post-processing-custom-instruction"
        bind:value
        rows={7}
        class="min-h-36 max-h-72 resize-y"
        maxlength={maximumBytes}
        aria-invalid={Boolean(error)}
        spellcheck
        {disabled}
      />
      {#if error}
        <Field.Error>{error}</Field.Error>
      {:else}
        <Field.Description>
          Sent as the system message; the transcript is sent separately, so no
          placeholder is needed. Ask for meaning to be preserved and for only
          the replacement text. Stored on this computer.
        </Field.Description>
      {/if}
    </Field.Field>
    <div class="mt-3 flex flex-wrap items-center justify-between gap-3">
    <span class="text-xs tabular-nums text-muted-foreground" aria-live="polite">
      {error ? "" : lengthNote(bytes, maximumBytes)}
    </span>
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={disabled || !canRestore}
      onclick={() => (value = recommended)}
    >
      <RotateCcwIcon data-icon="inline-start" />
      Restore recommended
    </Button>
    </div>
  </div>
</SettingsCard>
