<script lang="ts">
  import * as ToggleGroup from "$lib/components/ui/toggle-group";
  import type { ProfileDescriptor, Settings } from "$lib/state";

  type ProcessorSettings = Settings["postProcessing"];
  type S1MiniPatch = Partial<
    Pick<ProcessorSettings, "styling" | "structure" | "context">
  >;

  let {
    processor,
    profile,
    idPrefix,
    disabled = false,
    onChange,
  }: {
    processor: ProcessorSettings;
    profile: ProfileDescriptor;
    idPrefix: string;
    disabled?: boolean;
    onChange: (patch: S1MiniPatch) => void | Promise<unknown>;
  } = $props();

  const stylingOptions = $derived(profile.controls?.styling ?? []);
  const structureOptions = $derived(profile.controls?.structure ?? []);
  const contextOptions = $derived(profile.controls?.context ?? []);
  let stylingValue = $state("");
  let structureValue = $state("");
  let contextValue = $state("");

  $effect(() => {
    stylingValue = processor.styling;
    structureValue = processor.structure;
    contextValue = processor.context;
  });

  async function commitStyling(value: string) {
    if (!stylingOptions.includes(value)) {
      stylingValue = processor.styling;
      return;
    }
    if (value === processor.styling) return;
    if ((await onChange({ styling: value })) === false)
      stylingValue = processor.styling;
  }

  async function commitStructure(value: string) {
    if (!structureOptions.includes(value)) {
      structureValue = processor.structure;
      return;
    }
    if (value === processor.structure) return;
    if ((await onChange({ structure: value })) === false)
      structureValue = processor.structure;
  }

  async function commitContext(value: string) {
    if (!contextOptions.includes(value)) {
      contextValue = processor.context;
      return;
    }
    if (value === processor.context) return;
    if ((await onChange({ context: value })) === false)
      contextValue = processor.context;
  }

  function optionLabel(value: string): string {
    return value
      .replaceAll("-", " ")
      .replace(/\b\w/g, (character) => character.toUpperCase());
  }
</script>

<div class="settings-group">
  <div class="form-row" data-shape="field">
    <div class="form-caption min-w-0">
      <p id={`${idPrefix}-styling-label`} class="form-label">Styling</p>
      <p class="form-help">
        Semi Formal and Formal use capitals and full stops.
      </p>
    </div>
    <div class="form-control">
      <ToggleGroup.Root
        id={`${idPrefix}-styling`}
        layout="segments"
        class="grid-cols-[repeat(4,auto)] whitespace-nowrap"
        type="single"
        size="sm"
        spacing={1}
        bind:value={stylingValue}
        onValueChange={commitStyling}
        aria-labelledby={`${idPrefix}-styling-label`}
        disabled={disabled || stylingOptions.length < 2}
      >
        {#each stylingOptions as option (option)}
          <ToggleGroup.Item value={option} aria-label={`Use ${optionLabel(option)} styling`}
            >{optionLabel(option)}</ToggleGroup.Item
          >
        {/each}
      </ToggleGroup.Root>
    </div>
  </div>
  <div class="form-row" data-shape="field">
    <div class="form-caption min-w-0">
      <p id={`${idPrefix}-structure-label`} class="form-label">Structure</p>
    </div>
    <div class="form-control">
      <ToggleGroup.Root
        id={`${idPrefix}-structure`}
        layout="segments"
        class="auto-cols-fr grid-flow-col"
        type="single"
        size="sm"
        spacing={1}
        bind:value={structureValue}
        onValueChange={commitStructure}
        aria-labelledby={`${idPrefix}-structure-label`}
        {disabled}
      >
        {#each structureOptions as option (option)}
          <ToggleGroup.Item value={option}
            >{optionLabel(option)}</ToggleGroup.Item
          >
        {/each}
      </ToggleGroup.Root>
    </div>
  </div>
  <div class="form-row" data-shape="field">
    <div class="form-caption min-w-0">
      <p id={`${idPrefix}-context-label`} class="form-label">Context</p>
    </div>
    <div class="form-control">
      <ToggleGroup.Root
        id={`${idPrefix}-context`}
        layout="segments"
        class="auto-cols-fr grid-flow-col"
        type="single"
        size="sm"
        spacing={1}
        bind:value={contextValue}
        onValueChange={commitContext}
        aria-labelledby={`${idPrefix}-context-label`}
        {disabled}
      >
        {#each contextOptions as option (option)}
          <ToggleGroup.Item value={option}
            >{optionLabel(option)}</ToggleGroup.Item
          >
        {/each}
      </ToggleGroup.Root>
    </div>
  </div>
  {#if profile.language === "en"}
    <p class="form-note">
      English only. If the language is unknown, S1-mini assumes English;
      non-English speech keeps the raw text. This preset does not translate.
    </p>
  {/if}
</div>
