<script lang="ts">
  import { getContext, type Snippet } from "svelte";
  import {
    SETTINGS_VALIDATION,
    type SettingsValidationContext,
  } from "$lib/utils/settingsValidation";
  import FieldCaption from "./FieldCaption.svelte";

  let {
    id,
    label,
    hint = "",
    control,
    action,
  }: {
    id: string;
    label: string;
    hint?: string;
    /** The editable value, using the shared field geometry. */
    control: Snippet;
    /** Optional status or action that directly affects this value. */
    action?: Snippet;
  } = $props();

  const uid = $props.id();
  const labelID = `${uid}-label`;
  const hintID = `${uid}-hint`;
  const errorID = `${uid}-error`;
  const validation = getContext<SettingsValidationContext | undefined>(
    SETTINGS_VALIDATION,
  );
  const issue = $derived(
    validation?.issue?.control === id ? validation?.issue : null,
  );
</script>

<div
  class="form-row"
  data-shape="field"
  role="group"
  aria-labelledby={labelID}
  aria-describedby={[hint ? hintID : null, issue ? errorID : null]
    .filter(Boolean)
    .join(" ") || undefined}
>
  <FieldCaption
    {label}
    controlID={id}
    {labelID}
    description={hint}
    descriptionID={hintID}
    error={issue?.message}
    {errorID}
  />
  <div class="form-control">
    <div class="min-w-0 flex-1">{@render control()}</div>
    {#if action}<div class="form-value">
        {@render action()}
      </div>{/if}
  </div>
</div>
