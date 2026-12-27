<script lang="ts">
  import {
    type InstanceStatus,
    type Model,
    type ProviderDescriptor,
  } from "$bindings/managedruntime";
  import ChevronRightIcon from "@lucide/svelte/icons/chevron-right";
  import DownloadIcon from "@lucide/svelte/icons/download";
  import RefreshCwIcon from "@lucide/svelte/icons/refresh-cw";
  import SearchIcon from "@lucide/svelte/icons/search";
  import Trash2Icon from "@lucide/svelte/icons/trash-2";
  import XIcon from "@lucide/svelte/icons/x";
  import { Button } from "$lib/components/ui/button";
  import { Input } from "$lib/components/ui/input";
  import { localSetupOption } from "$lib/utils/localSetupPlan";
  import RuntimeModelDetails from "./RuntimeModelDetails.svelte";
  import {
    isCleanupRuntimeModel,
    isDiarizationRuntimeModel,
    isSpeechRuntimeModel,
    modelSize,
    runtimeModelRemoval,
    runtimeModelsDownloaded,
    runtimePresentation,
    selectedRuntimeModels,
    supportsSpeakerLabels,
  } from "$lib/utils/managedRuntime";
  import {
    runtimeModelGroups,
    runtimeVariantLabel,
    type RuntimeModelFamily,
    type RuntimeModelGroup,
  } from "$lib/utils/runtimeCatalog";

  let {
    models,
    entry,
    row,
    installed,
    locked,
    busy,
    cancelling,
    view,
    onRefresh,
    chosen = "",
    inUse = [],
    onUse,
    onRemove,
    onCancel,
    onTurnOff,
  }: {
    models: Model[];
    entry: ProviderDescriptor;
    row: InstanceStatus | undefined;
    installed: boolean;
    locked: boolean;
    busy: boolean;
    cancelling: boolean;
    view: ReturnType<typeof runtimePresentation>;
    onRefresh: () => void;
    /** Picked for an engine that is not installed yet. */
    chosen?: string;
    /** Models a workflow depends on, so they stay loaded. */
    inUse?: string[];
    onUse: (model: Model) => void;
    onRemove: (model: Model) => void;
    onCancel: () => void;
    /** Stops loading one of several models that run together. */
    onTurnOff: (model: Model) => void;
  } = $props();

  const uid = $props.id();
  let filter = $state("");
  let filterInput: HTMLInputElement | null = $state(null);
  let expandedFamilies = $state<Record<string, boolean>>({});
  let expandedGroups = $state<Record<string, boolean>>({});
  let searchGroups = $state<{ query: string; groups: Record<string, boolean> }>(
    { query: "", groups: {} },
  );
  let searchExpansion = $state<{
    query: string;
    families: Record<string, boolean>;
  }>({ query: "", families: {} });
  let expandedModels = $state<Record<string, boolean>>({});
  const largeCatalog = $derived(models.length > 6);
  const query = $derived(largeCatalog ? filter.trim().toLowerCase() : "");
  const groups = $derived(runtimeModelGroups(entry.id, models));
  const families = $derived(groups.flatMap((group) => group.families));
  const initialFamily = $derived(
    families.find((family) =>
      family.models.some((model) => model.id === row?.instance.model),
    )?.id ??
      families.find((family) =>
        family.models.some((model) => model.recommended),
      )?.id ??
      families[0]?.id,
  );
  const visibleGroups = $derived(
    groups
      .map((group) => ({
        ...group,
        families: group.families
          .map((family) => ({
            ...family,
            models: query
              ? family.models.filter(
                  (model) =>
                    model.name.toLowerCase().includes(query) ||
                    model.id.toLowerCase().includes(query),
                )
              : family.models,
          }))
          .filter((family) => family.models.length),
      }))
      .filter((group) => group.families.length),
  );
  const running = $derived(row?.status.state === "running");
  const supported = $derived(
    entry.supported && row?.status.supported !== false,
  );
  const unavailableReason = $derived(
    entry.unavailableReason || "This engine cannot run on this computer",
  );
  const controlsLocked = $derived(!supported || locked || running);
  // The current speaker model is about to be replaced, so it may be missing.
  const canAddSpeakers = $derived(
    installed &&
      row &&
      runtimeModelsDownloaded(
        { ...row.instance, diarizationModel: "" },
        models,
      ) &&
      supportsSpeakerLabels(
        entry.models?.find((model) => model.id === row.instance.model),
      ),
  );
  const catalogID = `${uid}-models`;
  const familyID = (id: string) => `${uid}-family-${id}`;
  const groupID = (id: string) => `${uid}-group-${id}`;
  const isGroupOpen = (group: RuntimeModelGroup) =>
    !group.label ||
    (query
      ? ((searchGroups.query === query
          ? searchGroups.groups[group.id]
          : undefined) ?? true)
      : (expandedGroups[group.id] ?? true));
  function toggleGroup(group: RuntimeModelGroup) {
    const open = !isGroupOpen(group);
    if (query)
      searchGroups = {
        query,
        groups: {
          ...(searchGroups.query === query ? searchGroups.groups : {}),
          [group.id]: open,
        },
      };
    else expandedGroups[group.id] = open;
  }
  const modelID = (id: string) => `${uid}-model-${encodeURIComponent(id)}`;
  const isFamilyOpen = (family: RuntimeModelFamily) =>
    !family.label ||
    (query
      ? ((searchExpansion.query === query
          ? searchExpansion.families[family.id]
          : undefined) ?? true)
      : (expandedFamilies[family.id] ??
        (!largeCatalog || family.id === initialFamily)));
  function toggleFamily(family: RuntimeModelFamily) {
    const open = !isFamilyOpen(family);
    if (query)
      searchExpansion = {
        query,
        families: {
          ...(searchExpansion.query === query ? searchExpansion.families : {}),
          [family.id]: open,
        },
      };
    else expandedFamilies[family.id] = open;
  }
  const task = (model: Model): string =>
    isDiarizationRuntimeModel(model)
      ? "Speakers"
      : isSpeechRuntimeModel(model)
        ? "Speech"
        : isCleanupRuntimeModel(model)
          ? "Cleanup"
          : model.realtime
            ? "Live"
            : "";
  function clearFilter() {
    filter = "";
    filterInput?.focus();
  }
</script>

<section class="catalog-section" aria-labelledby={`${uid}-heading`}>
  <div class="flex min-h-10 flex-wrap items-center justify-between gap-2 pb-2">
    <h3
      id={`${uid}-heading`}
      class="content-section-title flex items-center gap-2"
    >
      Models
    </h3>
    <div class="flex min-w-0 flex-wrap items-center gap-2">
      {#if largeCatalog}
        <div class="relative w-44 max-w-full">
          <SearchIcon
            class="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            type="search"
            aria-label="Filter models"
            aria-controls={catalogID}
            placeholder="Filter name or ID"
            bind:value={filter}
            bind:ref={filterInput}
            class="h-7 pl-7 pr-7 text-xs [&::-webkit-search-cancel-button]:hidden"
          />
          {#if filter}<Button
              variant="ghost"
              size="icon-xs"
              class="absolute right-0.5 top-1/2 -translate-y-1/2"
              aria-label="Clear model filter"
              title="Clear model filter"
              onclick={clearFilter}
              ><XIcon class="size-3.5" aria-hidden="true" /></Button
            >{/if}
        </div>
      {/if}
      {#if installed && supported}<Button
          variant="ghost"
          size="icon-xs"
          disabled={locked}
          aria-label="Refresh catalog"
          title="Refresh catalog"
          onclick={onRefresh}
          ><RefreshCwIcon class="size-3.5" aria-hidden="true" /></Button
        >{/if}
    </div>
  </div>
  <p class="content-meta pb-2">
    {!supported
      ? "This engine cannot run on this computer. You can still look through its models."
      : entry.models?.some(isDiarizationRuntimeModel)
        ? "One transcription model runs at a time. One speaker model and text to speech are optional."
        : entry.models?.some(isSpeechRuntimeModel)
          ? "One speech-to-text model runs at a time. A text-to-speech model can run beside it."
          : entry.models?.some(isCleanupRuntimeModel) &&
              !entry.models.every(isCleanupRuntimeModel)
            ? "One speech-to-text model runs at a time. A cleanup model can run beside it."
            : "One model runs at a time."}
  </p>
  <div
    id={catalogID}
    class="model-catalog min-w-0"
    role="region"
    aria-label="Model catalog"
  >
    {#each visibleGroups as group (group.id)}
      {const count = $derived(group.families.reduce(
        (count, family) => count + family.models.length,
        0,
      ))}
      <div class="catalog-group">
        {#if group.label}
          <button
            type="button"
            class="disclosure-trigger group-trigger"
            aria-label={`${group.label} models`}
            aria-expanded={isGroupOpen(group)}
            aria-controls={groupID(group.id)}
            onclick={() => toggleGroup(group)}
          >
            <ChevronRightIcon
              class="disclosure-chevron mt-0"
              aria-hidden="true"
            />
            <span>{group.label}</span>
            <span class="ml-auto text-xs font-normal text-muted-foreground"
              >{count} {count === 1 ? "model" : "models"}</span
            >
          </button>
        {/if}
        <div
          id={groupID(group.id)}
          class={{ "group-children": !!group.label }}
          hidden={!isGroupOpen(group)}
        >
          {#each group.families as family (family.id)}
            <div
              class={["catalog-family", { "catalog-named-family": !!family.label }]}
            >
              {#if family.label}
                <button
                  type="button"
                  class="disclosure-trigger family-trigger"
                  data-density="compact"
                  aria-label={`${family.label} models`}
                  aria-expanded={isFamilyOpen(family)}
                  aria-controls={familyID(family.id)}
                  onclick={() => toggleFamily(family)}
                >
                  <ChevronRightIcon
                    class="disclosure-chevron mt-0"
                    aria-hidden="true"
                  />
                  <span>{family.label}</span>
                  <span
                    class="ml-auto text-xs font-normal text-muted-foreground"
                    >{family.models.length}
                    {family.models.length === 1 ? "variant" : "variants"}</span
                  >
                </button>
              {/if}
              <div
                id={familyID(family.id)}
                class={{ "family-children": !!family.label }}
                hidden={!isFamilyOpen(family)}
              >
                {#each family.models as model (model.id)}
                  {const selected = $derived(selectedRuntimeModels(
                    row?.instance,
                  ).includes(model.id))}
                  {const replaces = $derived(
                    !isDiarizationRuntimeModel(model) &&
                      !isSpeechRuntimeModel(model) &&
                      !isCleanupRuntimeModel(model),
                  )}
                  {const removable =
                    $derived(!inUse.includes(model.id) &&
                    !!runtimeModelRemoval(row?.instance, model.id))}
                  {const loaded = $derived(selected && running)}
                  {const source =
                    $derived(entry.models?.find((qualified) => qualified.id === model.id)
                      ?.source ?? model.source)}
                  {const downloading =
                    $derived(row?.status.operation?.kind === "download" &&
                    row.status.operation.model === model.id)}
                  {const detailsOpen = $derived(expandedModels[model.id] ?? false)}
                  {const variant = $derived(runtimeVariantLabel(entry.id, model.id))}
                  <article
                    aria-label={model.name}
                    class={["catalog-model", { "model-selected": selected }]}
                  >
                    <div class="model-row">
                      <button
                        type="button"
                        class="disclosure-trigger model-identity"
                        data-density="compact"
                        id={`${modelID(model.id)}-trigger`}
                        aria-label={`Model details: ${model.name}`}
                        title={`${model.name} (${model.id})`}
                        aria-describedby={`${modelID(model.id)}-description`}
                        aria-expanded={detailsOpen}
                        aria-controls={modelID(model.id)}
                        onclick={() => {
                          expandedModels[model.id] = !detailsOpen;
                        }}
                      >
                        <ChevronRightIcon
                          class="disclosure-chevron mt-0"
                          aria-hidden="true"
                        />
                        <span class="min-w-0 flex-1">
                          <span
                            class="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5"
                          >
                            <span class="content-value min-w-0 break-words"
                              >{model.name}</span
                            >
                            {#if model.recommended}<span
                                class="shrink-0 text-2xs font-medium text-muted-foreground"
                                >Recommended</span
                              >{/if}
                          </span>
                          <span
                            id={`${modelID(model.id)}-description`}
                            class="mt-0.5 block break-words text-xs font-normal leading-relaxed text-muted-foreground"
                          >
                            {variant ||
                              localSetupOption(entry, model, "voice").summary ||
                              task(model)}
                          </span>
                        </span>
                      </button>
                      <span class="model-meta">
                        <span title={modelSize(model.sizeBytes)}
                          >{[
                            task(model),
                            model.sizeBytes ? modelSize(model.sizeBytes) : "",
                          ]
                            .filter(Boolean)
                            .join(" · ")}</span
                        >
                        {#if installed && supported}<span
                            class={selected
                              ? loaded
                                ? "text-success"
                                : "text-accent-text"
                              : ""}
                            >{[
                              downloading && busy
                                ? "Downloading"
                                : loaded
                                  ? "Running"
                                  : model.installed
                                    ? "Downloaded"
                                    : "",
                              model.installed && model.updateAvailable && !downloading
                                ? "Update available"
                                : "",
                            ]
                              .filter(Boolean)
                              .join(" · ")}</span
                          >{/if}
                      </span>
                      {#if supported}
                        <div class="model-actions">
                          {#if model.installed}<Button
                              variant="ghost"
                              size="icon-xs"
                              disabled={controlsLocked}
                              aria-label={`Delete ${model.name}`}
                              title={running
                                ? "Stop it to remove downloaded files"
                                : "Remove downloaded files"}
                              onclick={() => onRemove(model)}
                              ><Trash2Icon
                                class="size-3.5"
                                aria-hidden="true"
                              /></Button
                            >{/if}
                          {#if isDiarizationRuntimeModel(model) && (!installed || (!selected && !canAddSpeakers))}
                            <span class="content-meta text-right"
                              >Set up compatible transcription first</span
                            >
                          {:else if isDiarizationRuntimeModel(model) && !selected && model.requiresUpdate}
                            <span class="content-meta text-right"
                              >Update the engine first</span
                            >
                          {:else if !installed}
                            {const picked =
                              $derived(chosen === `${entry.id}/${model.id}`)}
                            <Button
                              variant={picked ? "soft" : "outline"}
                              size="xs"
                              aria-pressed={picked}
                              aria-label={`Choose ${model.name}`}
                              disabled={busy}
                              onclick={() => onUse(model)}
                              >{picked ? "Chosen" : "Choose"}</Button
                            >
                          {:else if !selected}<Button
                              variant="outline"
                              size="xs"
                              aria-label={`${model.installed ? "Use" : "Download and use"} ${model.name}`}
                              disabled={locked}
                              title={isDiarizationRuntimeModel(model) &&
                              row?.instance.diarizationModel
                                ? "Replaces the current speaker model"
                                : running && replaces
                                  ? "Replaces the running model"
                                  : undefined}
                              onclick={() => onUse(model)}
                              >{#if !model.installed}<DownloadIcon
                                  class="size-3"
                                  aria-hidden="true"
                                />Download and use{:else}Use{/if}</Button
                            >{:else if removable}<Button
                              data-action="turn-off"
                              variant="outline"
                              size="xs"
                              disabled={controlsLocked}
                              title={running
                                ? "Stop it to turn this off"
                                : "Stops loading this model. Downloaded files are kept."}
                              onclick={() => onTurnOff(model)}>Turn off</Button
                            >{/if}
                        </div>
                      {/if}
                    </div>
                    {#if downloading}<div
                        class="space-y-1 py-2 pl-[30px] pr-2 text-xs text-secondary-foreground"
                        role="status"
                      >
                        {#if busy}
                          <div class="flex items-center justify-between gap-3">
                            <span>{model.name} download</span>
                            <Button
                              variant="outline"
                              size="xs"
                              disabled={cancelling}
                              onclick={onCancel}>Cancel</Button
                            >
                          </div>
                          {#if view.percent !== null}<progress
                              class="w-full"
                              max="100"
                              value={view.percent}
                              aria-label={`${model.name} download progress`}
                            ></progress>{/if}
                          <p>
                            {view.activity}{view.transferred
                              ? ` · ${view.transferred}`
                              : ""}
                          </p>
                        {:else if view.completion}<p>{view.completion}</p>{/if}
                      </div>{/if}
                    <div
                      id={modelID(model.id)}
                      hidden={!detailsOpen}
                      class="model-details"
                    >
                      {#if detailsOpen}
                        <RuntimeModelDetails
                          modelID={model.id}
                          {variant}
                          {source}
                        />
                      {/if}
                    </div>
                  </article>
                {/each}
              </div>
            </div>
          {/each}
        </div>
      </div>
    {:else}
      <p
        class="py-6 text-center text-[13px] text-muted-foreground"
        role="status"
      >
        {query
          ? "No models match your filter."
          : "No models for this engine yet."}
      </p>
    {/each}
  </div>
</section>

<style>
  .catalog-section {
    padding-block: 16px 4px;
  }
  .model-catalog {
    container-type: inline-size;
    margin-top: 4px;
    border: 1px solid var(--hairline);
    border-radius: 6px;
    background: var(--card);
  }
  .catalog-group + .catalog-group {
    border-top: 1px solid var(--hairline);
  }
  .group-trigger,
  .group-trigger[aria-expanded="true"] {
    min-height: 40px;
    align-items: center;
    padding: 10px 12px;
    background: var(--secondary);
    font-weight: 600;
  }
  .group-trigger :global(.disclosure-chevron),
  .family-trigger :global(.disclosure-chevron) {
    margin-top: 0;
  }
  .catalog-group:first-child > .group-trigger {
    border-radius: 5px 5px 0 0;
  }
  .group-trigger:hover,
  .family-trigger:hover {
    background: var(--subtle-fill-hover);
  }
  .group-children {
    padding: 4px 10px 8px;
  }
  .catalog-named-family + .catalog-named-family {
    border-top: 1px solid var(--hairline);
  }
  .family-trigger,
  .family-trigger[aria-expanded="true"] {
    min-height: 36px;
    align-items: center;
    padding: 8px;
    background: transparent;
    font-weight: 600;
  }
  .family-children {
    margin: 0 8px 8px 15px;
    padding-left: 6px;
    border-left: 1px solid var(--hairline);
  }
  .catalog-model + .catalog-model {
    border-top: 1px solid var(--hairline);
  }
  .model-selected {
    box-shadow: inset 2px 0 var(--accent-text);
  }
  .model-selected .model-row {
    background: var(--accent-wash);
  }
  .model-details {
    margin: 0 10px 10px 30px;
    border-top: 1px solid var(--hairline);
  }
  .model-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto auto;
    min-height: 56px;
    align-items: center;
    gap: 4px 12px;
    padding: 4px 12px 4px 0;
  }
  .model-meta {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    font-size: 12px;
    line-height: 1.5;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    color: var(--muted-foreground);
  }
  .model-actions {
    display: flex;
    min-width: 168px;
    align-items: center;
    justify-content: flex-end;
    gap: 4px;
  }
  .model-identity,
  .model-identity[aria-expanded="true"] {
    display: flex;
    min-width: 0;
    min-height: 44px;
    align-items: center;
    gap: 8px;
    padding: 6px 8px;
    text-align: left;
    background: transparent;
  }
  .model-identity:hover {
    background: var(--subtle-fill-hover);
  }
  .model-identity:focus-visible {
    outline: 2px solid var(--ring);
    outline-offset: -2px;
  }
  .model-selected .model-identity:hover {
    background: transparent;
  }
  @container (max-width: 560px) {
    .model-row {
      grid-template-columns: minmax(0, 1fr) auto;
      padding-block: 4px 8px;
    }
    .model-identity {
      grid-column: 1 / -1;
    }
    .model-meta {
      align-items: flex-start;
      padding-left: 30px;
      white-space: normal;
    }
  }
</style>
