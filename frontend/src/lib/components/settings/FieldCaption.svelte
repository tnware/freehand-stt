<script lang="ts">
  import { getContext, untrack } from "svelte";
  import CircleAlertIcon from "@lucide/svelte/icons/circle-alert";
  import {
    SETTINGS_VALIDATION,
    type SettingsValidationContext,
  } from "$lib/utils/settingsValidation";

  let {
    label,
    controlID,
    labelID,
    description = "",
    descriptionID,
    error = "",
    errorID,
  }: {
    label: string;
    controlID?: string;
    labelID?: string;
    description?: string;
    descriptionID?: string;
    error?: string;
    errorID?: string;
  } = $props();
  const validation = getContext<SettingsValidationContext | undefined>(
    SETTINGS_VALIDATION,
  );
  $effect(() => {
    if (error) return untrack(() => validation?.showAtField());
  });
</script>

<div class="form-caption min-w-0">
  {#if controlID}
    <label
      id={labelID}
      for={controlID}
      class="form-label cursor-pointer"
      >{label}</label
    >
  {:else}
    <p
      id={labelID}
      class="form-label"
    >
      {label}
    </p>
  {/if}
  {#if description}
    <p
      id={descriptionID}
      class="form-help"
    >
      {description}
    </p>
  {/if}
  {#if error}
    <p
      id={errorID}
      class="form-error"
    >
      <CircleAlertIcon class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
      <span class="min-w-0 [overflow-wrap:anywhere]">{error}</span>
    </p>
  {/if}
</div>
