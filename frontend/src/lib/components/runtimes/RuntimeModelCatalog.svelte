<script lang="ts">
  import { tick } from "svelte";
  import { Role } from "$bindings/compatibility";
  import {
    ProviderID,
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
  import RuntimeModelDetails from "./RuntimeModelDetails.svelte";
  import {
    isSpeechRuntimeModel,
    modelSize,
    runtimePresentation,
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
    onGet,
    onSelect,
    onRemove,
    onCancel,
    onDisableSpeech,
    preferredRole,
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
    onGet: (model: Model) => void;
    onSelect: (model: Model) => void;
    onRemove: (model: Model) => void;
    onCancel: () => void;
    onDisableSpeech: () => void;
    preferredRole?: Role;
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
  const groups = $derived(runtimeModelGroups(entry.id, models, preferredRole));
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
    entry.unavailableReason || "This runtime is unavailable on this machine",
  );
  const controlsLocked = $derived(!supported || locked || running);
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
    isSpeechRuntimeModel(model)
      ? "Speech"
      : model.contracts?.some(
            (contract) => contract.role === Role.PostProcessing,
          )
        ? "Cleanup"
        : model.realtime
          ? "Streaming"
          : "Batch";
  /** Explicit keyboard-accessible navigation. No model action is invoked. */
  export async function focusRole(role: Role) {
    const group = groups.find((group) =>
      group.families.some((family) =>
        family.models.some((model) =>
          model.contracts?.some((contract) => contract.role === role),
        ),
      ),
    );
    const family = group?.families.find((family) =>
      family.models.some((model) =>
        model.contracts?.some((contract) => contract.role === role),
      ),
    );
    const model = family?.models.find((model) =>
      model.contracts?.some((contract) => contract.role === role),
    );
    if (!group || !family || !model) return;
    filter = "";
    expandedGroups[group.id] = true;
    expandedFamilies[family.id] = true;
    await tick();
    const target = document.getElementById(`${modelID(model.id)}-trigger`);
    target?.focus();
    target?.scrollIntoView({ block: "nearest" });
  }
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
      ? "This runtime is unavailable on this machine. You can still look through its models."
      : !installed
        ? "What you can download once the runtime is installed."
        : running
          ? "Stop the runtime to download, remove, or select a model."
          : "Selecting a model does not download it."}
  </p>
  {#if supported && entry.id === ProviderID.WhisperCPP && models.some((model) => model.recommended)}
    <p class="content-meta pb-2">
      For a starting point, choose a model marked Recommended. Expand a family
      to compare language and file variants.
    </p>
  {/if}
  {#if supported && entry.models?.some(isSpeechRuntimeModel)}
    <p class="content-meta pb-2">
      Choose one transcription model and optionally a speech model. Both load in
      this runtime; Start and Stop affect both.
    </p>
  {/if}
  <div
    id={catalogID}
    class="model-catalog min-w-0"
    role="region"
    aria-label="Model catalog"
  >
    {#each visibleGroups as group (group.id)}
      {@const count = group.families.reduce(
        (count, family) => count + family.models.length,
        0,
      )}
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
          class:group-children={!!group.label}
          hidden={!isGroupOpen(group)}
        >
          {#each group.families as family (family.id)}
            <div
              class="catalog-family"
              class:catalog-named-family={!!family.label}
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
                class:family-children={!!family.label}
                hidden={!isFamilyOpen(family)}
              >
                {#each family.models as model (model.id)}
                  {@const speechModel = isSpeechRuntimeModel(model)}
                  {@const selected =
                    model.id ===
                    (speechModel
                      ? row?.instance.speechModel
                      : row?.instance.model)}
                  {@const loaded = selected && running}
                  {@const source =
                    entry.models?.find((qualified) => qualified.id === model.id)
                      ?.source ?? model.source}
                  {@const downloading =
                    row?.status.operation?.kind === "download" &&
                    row.status.operation.model === model.id}
                  {@const detailsOpen = expandedModels[model.id] ?? false}
                  {@const variant = runtimeVariantLabel(entry.id, model.id)}
                  <article
                    aria-label={model.name}
                    class="catalog-model"
                    class:model-selected={selected}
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
                            {model.description || variant || task(model)}
                          </span>
                        </span>
                      </button>
                      <span class="model-meta">
                        <span title={modelSize(model.sizeBytes)}
                          >{task(model)}{model.sizeBytes
                            ? ` · ${modelSize(model.sizeBytes)}`
                            : ""}</span
                        >
                        {#if installed && supported}<span
                            class={selected
                              ? loaded
                                ? "text-success"
                                : "text-accent-text"
                              : ""}
                            >{[
                              selected ? (loaded ? "Loaded" : "Selected") : "",
                              downloading && busy
                                ? "Downloading"
                                : model.installed
                                  ? "Downloaded"
                                  : selected
                                    ? "Not downloaded"
                                    : "",
                            ]
                              .filter(Boolean)
                              .join(" · ")}</span
                          >{/if}
                      </span>
                      {#if installed && supported}
                        <div class="model-actions">
                          {#if !(downloading && busy)}
                            {#if !model.installed}<Button
                                variant="outline"
                                size="xs"
                                disabled={controlsLocked}
                                title={running
                                  ? "Stop the runtime before downloading a model"
                                  : undefined}
                                onclick={() => onGet(model)}
                                ><DownloadIcon
                                  class="size-3"
                                  aria-hidden="true"
                                />Download</Button
                              >{:else}<Button
                                variant="ghost"
                                size="icon-xs"
                                disabled={controlsLocked}
                                aria-label={`Delete ${model.name}`}
                                title="Remove downloaded files"
                                onclick={() => onRemove(model)}
                                ><Trash2Icon
                                  class="size-3.5"
                                  aria-hidden="true"
                                /></Button
                              >{/if}
                          {/if}
                          {#if !selected}<Button
                              variant={model.installed ? "outline" : "ghost"}
                              size="xs"
                              disabled={controlsLocked}
                              title={running
                                ? "Stop the runtime before selecting a model"
                                : "Select this model without downloading files"}
                              onclick={() => onSelect(model)}>Select</Button
                            >{:else if speechModel}<Button
                              variant="outline"
                              size="xs"
                              disabled={controlsLocked}
                              title="Deselect this speech model. Downloaded files are kept."
                              onclick={onDisableSpeech}>Disable</Button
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
                              class="h-1.5 w-full accent-primary"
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
          : "No qualified models in this runtime's catalog yet."}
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
    min-width: 164px;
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
