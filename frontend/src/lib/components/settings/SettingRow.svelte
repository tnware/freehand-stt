<script lang="ts">
  import { getContext, type Snippet } from "svelte";
  import {
    SETTINGS_VALIDATION,
    type SettingsValidationContext,
  } from "$lib/utils/settingsValidation";
  import FieldCaption from "./FieldCaption.svelte";

  let {
    title,
    stacked = false,
    description = "",
    controlID,
    control,
    children,
  }: {
    title: string;
    /** Content that needs the whole row, such as a long text field. */
    stacked?: boolean;
    description?: string;
    controlID?: string;
    /** A compact trailing control, or the current value beside `children`. */
    control?: Snippet;
    /** A control that fills the shared field column. */
    children?: Snippet;
  } = $props();

  const uid = $props.id();
  const titleID = `${uid}-title`;
  const descriptionID = `${uid}-description`;
  const errorID = `${uid}-error`;
  const validation = getContext<SettingsValidationContext | undefined>(
    SETTINGS_VALIDATION,
  );
  const issue = $derived(
    controlID && validation?.issue?.control === controlID
      ? validation.issue
      : null,
  );
</script>

<div
  class="form-row"
  data-shape={stacked ? "stacked" : children ? "field" : "inline"}
  role="group"
  aria-labelledby={titleID}
  aria-describedby={[description ? descriptionID : null, issue ? errorID : null]
    .filter(Boolean)
    .join(" ") || undefined}
>
  <FieldCaption
    label={title}
    {controlID}
    labelID={titleID}
    {description}
    {descriptionID}
    error={issue?.message}
    {errorID}
  />
  {#if children}
    <div class="form-control">
      <div class="min-w-0 flex-1">{@render children()}</div>
      {#if control}<div class="form-value">{@render control()}</div>{/if}
    </div>
  {:else if control}
    <div class="form-control">{@render control()}</div>
  {/if}
</div>
