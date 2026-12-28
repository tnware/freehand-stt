<script lang="ts">
  import { pickerControl } from "$lib/utils/controlStyles";
  import * as Picker from "$lib/components/ui/combobox";
  import FieldHelp from "./FieldHelp.svelte";
  import { modelSources } from "$lib/utils/modelSources";
  import { Combobox } from "bits-ui";
  import PickerRefreshButton from "./PickerRefreshButton.svelte";
  import * as Menu from "$lib/components/ui/dropdown-menu";
  import CheckIcon from "@lucide/svelte/icons/check";
  import EllipsisIcon from "@lucide/svelte/icons/ellipsis";
  import EraserIcon from "@lucide/svelte/icons/eraser";
  import { Purpose } from "$bindings/savedconnection";
  import type { SettingsEditor } from "$lib/stores/editor.svelte";
  import type { ManagedRuntimeState } from "$lib/stores/managed-runtime.svelte";
  import type { Role } from "$bindings/compatibility";
  import type { ID } from "$bindings/modelprofile";
  import ModelTypePicker from "./ModelTypePicker.svelte";
  import {
    applyModelType,
    modelFor,
    modelOptions,
    modelTypes,
    rememberedModels,
  } from "$lib/utils/modelSettings";
  import ManagedRuntimeControls from "$lib/components/home/ManagedRuntimeControls.svelte";

  let {
    id,
    editor,
    purpose,
    role,
    runtime,
    onManageRuntime,
    serverLoaded = false,
    disabled = false,
  }: {
    id: string;
    editor: SettingsEditor;
    purpose: Purpose;
    /** What a local engine runs for this feature; transcription if omitted. */
    role?: Role;
    runtime: ManagedRuntimeState;
    onManageRuntime: () => void;
    /** The server decides its model, so there is nothing to choose. */
    serverLoaded?: boolean;
    disabled?: boolean;
  } = $props();
  const settings = $derived(editor.draft!);
  const instanceID = $derived(
    settings.savedConnections.entries?.find(
      (entry) => entry.id === settings.savedConnections.selected?.[purpose],
    )?.details.managedInstanceID,
  );
  const value = $derived(modelFor(settings, purpose));
  const models = $derived(editor.checks.resultFor(purpose)?.modelIDs ?? []);
  const savedModels = $derived(
    rememberedModels(settings, purpose).map((entry) => entry.model),
  );
  const status = $derived(editor.checks.statusFor(purpose));
  const help = $derived(
    serverLoaded
      ? "This server uses the model it already has loaded. To use another, change it on the server."
      : "Each model keeps its own options. Refreshing reads the server’s list; it does not load or run a model, and a listed model may not suit this task.",
  );
  let open = $state(false),
    query = $state("");
  const allModels = $derived([
    ...new Set([...savedModels, ...models, ...(value ? [value] : [])]),
  ]);
  const matches = $derived(
    allModels.filter((model) =>
      model.toLowerCase().includes(query.trim().toLowerCase()),
    ),
  );
  const custom = $derived(
    query.trim() && !allModels.includes(query.trim()) ? query.trim() : "",
  );
  const choices = $derived(
    [...matches, ...(custom ? [custom] : [])].map((model) => ({
      value: model,
      label: model,
    })),
  );
  function choose(model: string) {
    if (!model || disabled || !editor.chooseModel(purpose, model)) return;
    open = false;
    query = "";
  }
  const languageOf = () =>
    purpose === Purpose.Voice
      ? settings.voiceTranscription.language
      : settings.language;
  /** A type with its own list of languages may not have the one in use. */
  let languageNotice = $state("");
  function chooseType(type: ID) {
    const before = languageOf();
    if (disabled || !applyModelType(settings, purpose, type)) return;
    const after = languageOf();
    const label = modelTypes(settings, purpose)
      .find(({ id }) => id === type)
      ?.languages?.find(({ code }) => code === after)?.label;
    languageNotice =
      after === before
        ? ""
        : `This model does not have the language chosen before. ${label ?? after} is selected now.`;
  }
  /** Looking for a model is a reason to ask again after a failed check. */
  const lookUp = () => void editor.checks.ensure(purpose, true);
</script>

{#if instanceID}
  <ManagedRuntimeControls
    {runtime}
    {role}
    {instanceID}
    {disabled}
    onManage={onManageRuntime}
  />
{:else}
  <div class="form-row" data-shape="field">
    <div class="form-caption min-w-0">
      {@render caption()}
      <div class="form-help">{@render notes()}</div>
    </div>
    <div class="form-control">
      <div class="min-w-0 flex-1">{@render field()}</div>
      <div class="form-value">{@render actions()}</div>
    </div>
  </div>
  {#if value || serverLoaded}<ModelTypePicker
      id={`${id}-type`}
      value={modelOptions(settings, purpose).profile}
      types={modelTypes(settings, purpose)}
      {disabled}
      onChange={chooseType}
    />{/if}
  {#if languageNotice}<p class="form-note" role="status">
      {languageNotice}
    </p>{/if}
{/if}

{#snippet caption()}
  <div class="flex items-center gap-1">
    <label for={id} class="form-label">Model</label><FieldHelp
      label="About model settings"
      text={help}
    />
  </div>
{/snippet}

{#snippet actions()}
  <PickerRefreshButton
    label={serverLoaded ? "Check server" : "Refresh models"}
    busy={status === "loading"}
    {disabled}
    onclick={() => void editor.checks.checkFor(purpose)}
  />
  {#if savedModels.includes(value) && !serverLoaded}<Menu.Root>
      <Menu.Trigger
        aria-label="Model actions"
        class="inline-flex size-7 items-center justify-center rounded-sm text-muted-foreground hover:bg-subtle-fill-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
        {disabled}
      >
        <EllipsisIcon class="size-4" />
      </Menu.Trigger><Menu.Content
        align="end"
        class="w-60 max-w-[calc(100vw-24px)]"
      >
        <Menu.Item
          onclick={() => void editor.forgetModel(purpose)}
          class="gap-2.5 px-3 py-2.5"
        >
          <EraserIcon class="size-4 text-muted-foreground" />
          <span>Forget this model’s options</span>
        </Menu.Item>
      </Menu.Content>
    </Menu.Root>{/if}
{/snippet}

{#snippet field()}
  {#if serverLoaded}<p {id} class="text-sm text-muted-foreground">
      Model loaded on the server
    </p>
  {:else}<Combobox.Root
      type="single"
      bind:value={() => value, choose}
      inputValue={open ? query : value}
      bind:open
      items={choices}
      onOpenChange={(next) => {
        if (next) lookUp();
        else query = "";
      }}
      allowDeselect={false}
      {disabled}
    >
      <div class="relative">
        <Combobox.Input
          data-slot="combobox-input"
          {id}
          aria-label="Choose model"
          aria-describedby={`${id}-help${["idle", "ready"].includes(status) ? "" : ` ${id}-status`}`}
          placeholder="Search or type a model name…"
          class={pickerControl}
          spellcheck={false}
          onclick={() => {
            if (!open) {
              open = true;
              lookUp();
            }
          }}
          oninput={(e) => {
            query = e.currentTarget.value;
            open = true;
          }}
          onkeydown={(e) => {
            if (
              e.key === "Enter" &&
              query.trim() &&
              !e.currentTarget.getAttribute("aria-activedescendant")
            ) {
              e.preventDefault();
              choose(query.trim());
            }
          }}
        >
          {#snippet child({ props })}<input
              {...props}
              title={value}
              value={open ? query : value}
            />{/snippet}
        </Combobox.Input>
        <Picker.Trigger aria-label="Show models" />
      </div>
      <Picker.Content>
        <p
          class="border-b border-border px-3 py-2 text-xs leading-relaxed text-muted-foreground"
        >
          Choose a model, or type its exact name. Listed models are not tested.
        </p>
        {#key query}{#each choices as choice (choice.value)}
            <Picker.Item value={choice.value} label={choice.label}>
              <span class="min-w-0 flex-1 break-all">
                {custom === choice.value
                  ? `Use “${choice.value}”`
                  : choice.value}
              </span>
              <span class="shrink-0 text-xs text-muted-foreground">
                {modelSources(choice.value, models, savedModels)}
              </span>
              {#if value === choice.value}<span class="sr-only">
                  Selected
                </span><CheckIcon class="size-3.5 shrink-0" />{/if}
            </Picker.Item>
          {:else}<p class="px-3 py-3 text-xs text-muted-foreground">
              Type a model’s name, or refresh the list.
            </p>{/each}{/key}
      </Picker.Content>
    </Combobox.Root>{/if}
{/snippet}

{#snippet notes()}
  {#if status === "loading"}
    <p id={`${id}-status`} role="status">Loading the list of models…</p>
  {:else if status === "failed"}
    <p id={`${id}-status`} role="status" class="text-warning">
      Could not read the server’s list of models. You can type the model’s name.
    </p>
  {:else if status === "empty" && !serverLoaded}
    <p id={`${id}-status`} role="status">
      This server lists no models for this. Choose another server, or type the
      model’s name.
    </p>
  {:else if value && !serverLoaded}
    <p>{modelSources(value, models, savedModels)}</p>
  {/if}
  <p id={`${id}-help`} class="sr-only">{help}</p>
{/snippet}
