<script lang="ts">
  import { ID, type Profile } from "$bindings/modelprofile";
  import ProviderIcon from "$lib/components/ProviderIcon.svelte";
  import { getContext, untrack } from "svelte";
  import {
    SETTINGS_VALIDATION,
    type SettingsValidationContext,
  } from "$lib/utils/settingsValidation";
  import { modelTypeName } from "$lib/utils/modelSettings";
  import { Badge } from "$lib/components/ui/badge";
  import * as Select from "$lib/components/ui/select";

  let {
    id,
    value,
    types,
    onChange,
    disabled = false,
  }: {
    id: string;
    value: string;
    types: Profile[];
    onChange: (id: ID) => void;
    disabled?: boolean;
  } = $props();
  const validation = getContext<SettingsValidationContext | undefined>(
    SETTINGS_VALIDATION,
  );
  const issue = $derived(
    validation?.issue?.control === id ? validation.issue : null,
  );
  $effect(() => {
    if (issue) return untrack(() => validation?.showAtField());
  });
  const selected = $derived(types.find((p) => p.id === (value || ID.Generic)));
  function select(value: string) {
    const type = types.find((p) => p.id === value);
    if (type) onChange(type.id);
  }
</script>

{#if types.length > 1 || selected?.id !== ID.Generic}
  <div class="form-row" data-shape="field">
    <div class="form-caption min-w-0">
      <label for={id} class="form-label">Model type</label>
      <p id={`${id}-help`} class="form-help">
        {selected && selected.id !== ID.Generic
          ? selected.description
          : "If your model is listed, choose it to get its own options."}
      </p>
      {#if !selected}<p id={`${id}-unavailable`} class="text-xs text-warning">
          This server cannot run the model type chosen before. Choose another.
        </p>{/if}
      {#if issue}<p id={`${id}-issue`} class="text-xs text-destructive">
          {issue.message}
        </p>{/if}
    </div>
    <div class="form-control">
      <div class="min-w-0 flex-1">
        <Select.Root
          type="single"
          value={value || ID.Generic}
          onValueChange={select}
          {disabled}
        >
          <Select.Trigger
            {id}
            class="w-full"
            aria-invalid={!!issue}
            aria-describedby={`${id}-help${issue ? ` ${id}-issue` : ""}${!selected ? ` ${id}-unavailable` : ""}`}
          >
            <span class="flex min-w-0 items-center gap-2">
              {#if selected && selected.id !== ID.Generic}<ProviderIcon
                  profile={selected.id}
                  size={18}
                />{/if}
              <span class="truncate">
                {selected ? modelTypeName(selected) : "Choose a type"}
              </span>
            </span>
          </Select.Trigger>
          <Select.Content
            class="w-(--bits-select-anchor-width) max-w-[calc(100vw-24px)]"
          >
            {#each types as type (type.id)}
              <Select.Item
                value={type.id}
                label={modelTypeName(type)}
                class="items-start gap-2.5 py-2.5 pl-3 pr-8 [&>span:last-child]:min-w-0 [&>span:last-child]:shrink [&>span:last-child]:items-start"
              >
                <span class="grid w-[18px] shrink-0 place-items-center pt-0.5">
                  {#if type.id !== ID.Generic}<ProviderIcon
                      profile={type.id}
                      size={18}
                    />{/if}
                </span>
                <span class="min-w-0">
                  <span class="block font-medium">{modelTypeName(type)}</span>
                  <span
                    class="mt-0.5 block text-xs leading-relaxed text-muted-foreground whitespace-normal"
                  >
                    {type.description}
                  </span>
                </span>
              </Select.Item>
            {/each}
          </Select.Content>
        </Select.Root>
      </div>
    </div>
  </div>
{/if}
{#if selected?.language || selected?.reasoningOffRequired}
  <div
    class="flex flex-wrap items-center gap-2 py-2.5 text-xs text-muted-foreground"
  >
    {#if selected.language}<Badge variant="outline">
        {selected.language === "en" ? "English only" : selected.language}
      </Badge>{/if}
    {#if selected.reasoningOffRequired}<Badge variant="outline">
        Reasoning off
      </Badge>
      <span>
        {selected.capabilities.cleanupDisableReasoning
          ? "Turned off for each request."
          : "Turn reasoning off on the server; Freehand cannot do it for this server type."}
      </span>
    {/if}
  </div>
{/if}
