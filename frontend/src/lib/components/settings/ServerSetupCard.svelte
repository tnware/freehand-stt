<script lang="ts">
  import { onDestroy, onMount, tick } from "svelte";
  import { Events } from "@wailsio/runtime";
  import ArrowLeftIcon from "@lucide/svelte/icons/arrow-left";
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import ProviderIcon from "$lib/components/ProviderIcon.svelte";
  import { Button } from "$lib/components/ui/button";
  import { Input } from "$lib/components/ui/input";
  import { Switch } from "$lib/components/ui/switch";
  import * as Select from "$lib/components/ui/select";
  import { ID } from "$bindings/compatibility";
  import { Purpose } from "$bindings/savedconnection";
  import type { Session } from "$lib/stores/session.svelte";
  import { ServerSetup } from "$lib/stores/server-setup.svelte";
  import { platformPresentation } from "$lib/platform";
  import { endpointHost } from "$lib/utils/endpoint";
  import { connectionWorkflows } from "$lib/utils/connectionChoices";
  import { modelTypeName } from "$lib/utils/modelSettings";

  let {
    session,
    purpose,
    disabled = false,
    onChoosePurpose,
    onBack,
    onManual,
    onDone,
  }: {
    session: Session;
    /** The feature that will use the server, or null to only save it. */
    purpose: Purpose | null;
    disabled?: boolean;
    /** Offers the choice of feature here, where no page decides it. */
    onChoosePurpose?: (purpose: Purpose | null) => void;
    onBack?: () => void;
    /** Leaves the check out, for a server that is off or needs headers. */
    onManual?: () => void;
    onDone?: (id: string) => void;
  } = $props();

  const uid = $props.id();
  // svelte-ignore state_referenced_locally
  const setup = new ServerSetup(session.editor, () => purpose);
  const store = $derived(
    platformPresentation(session.editor.applied?.platform).credentialStore,
  );
  const locked = $derived(disabled || setup.busy);
  const profile = $derived(
    setup.profiles.find((entry) => entry.id === setup.profile),
  );
  const replaces = $derived.by(() => {
    const catalog = session.editor.applied?.savedConnections;
    const id = purpose && catalog?.selected?.[purpose];
    return catalog?.entries?.find((entry) => entry.id === id)?.name ?? "";
  });
  let query = $state("");
  const matches = $derived(
    (setup.models ?? []).filter((model) =>
      model.toLowerCase().includes(query.trim().toLowerCase()),
    ),
  );
  const finishLabel = $derived(
    purpose === Purpose.Cleanup
      ? "Turn on cleanup"
      : purpose === Purpose.Speech
        ? "Turn on text to speech"
        : "Use this server",
  );
  const useLabel = $derived(
    connectionWorkflows.find((task) => task.id === purpose)?.label ??
      "Nothing yet, just save it",
  );
  export function touched() {
    return !!setup.address.trim() || !!setup.apiKey || setup.busy;
  }
  // A typed key lives only while this card is on screen.
  onMount(() => Events.On("shell:hidden", () => (setup.apiKey = "")));
  onDestroy(() => setup.clear());

  async function finish() {
    await setup.finish(onDone);
  }
  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (locked) return;
    if (setup.phase === "model") return finish();
    query = "";
    // A server with its own model, or with nothing to run yet, has no more to ask.
    if (
      (await setup.connect()) &&
      setup.complete &&
      (!purpose || setup.serverLoaded)
    )
      await finish();
  }
</script>

<form class="server-card" aria-label="Connect to a server" onsubmit={submit}>
  {#if setup.phase === "address" || setup.phase === "checking"}
    {#if onChoosePurpose}<div class="server-field">
        <label for={`${uid}-use`} class="content-value">Use it for</label>
        <Select.Root
          type="single"
          value={purpose ?? "none"}
          onValueChange={(value) => {
            onChoosePurpose(
              connectionWorkflows.find((task) => task.id === value)?.id ?? null,
            );
            void tick().then(() => setup.useChanged());
          }}
          disabled={locked}
        >
          <Select.Trigger id={`${uid}-use`} class="w-full"
            >{useLabel}</Select.Trigger
          >
          <Select.Content>
            {#each connectionWorkflows as task (task.id)}<Select.Item
                value={task.id}
                label={task.label}>{task.label}</Select.Item
              >{/each}
            <Select.Separator /><Select.Item value="none"
              >Nothing yet, just save it</Select.Item
            >
          </Select.Content>
        </Select.Root>
        {#if replaces}<p class="content-meta">
            {useLabel} uses {replaces} now and will switch to this server.
          </p>{/if}
      </div>{/if}
    <div class="server-field">
      <label for={`${uid}-address`} class="content-value">Server address</label>
      <Input
        id={`${uid}-address`}
        type="text"
        inputmode="url"
        class="font-mono"
        placeholder="https://server.example/v1"
        spellcheck={false}
        autocomplete="off"
        disabled={locked}
        bind:value={setup.address}
      />
    </div>
    {#if setup.reach === "network"}
      <div class="flex items-start justify-between gap-4">
        <label for={`${uid}-plain`} class="min-w-0">
          <span class="content-value block">Allow an unencrypted connection</span>
          <span class="content-meta mt-0.5 block"
            >This address starts with http://, so others on the network can read
            what you send, including an API key. Only use it on a network you
            trust.</span
          >
        </label>
        <Switch
          id={`${uid}-plain`}
          disabled={locked}
          bind:checked={setup.allowUnencrypted}
        />
      </div>
    {/if}
    <div class="server-field">
      <label for={`${uid}-key`} class="content-value"
        >API key <span class="font-normal text-muted-foreground"
          >· only if your server needs one</span
        ></label
      >
      <Input
        id={`${uid}-key`}
        type="password"
        autocomplete="new-password"
        maxlength={2048}
        disabled={locked}
        bind:value={setup.apiKey}
      />
      {#if setup.apiKey}<p class="content-meta">
          Kept in {store}, never in Freehand’s files.
        </p>{/if}
    </div>
    <div class="server-field">
      <label for={`${uid}-type`} class="content-value">Server type</label>
      <Select.Root
        type="single"
        bind:value={() => setup.profile, (value) => (setup.profile = value)}
        disabled={locked}
      >
        <Select.Trigger id={`${uid}-type`} class="w-full">
          <span class="flex min-w-0 items-center gap-2"
            ><ProviderIcon profile={setup.profile} size={18} /><span
              class="truncate">{profile?.label ?? "Choose a server type"}</span
            ></span
          >
        </Select.Trigger>
        <Select.Content class="max-h-80">
          {#each setup.profiles as entry (entry.id)}<Select.Item
              value={entry.id}
              label={entry.label}
              ><ProviderIcon
                profile={entry.id}
                size={18}
              />{entry.label}</Select.Item
            >{/each}
        </Select.Content>
      </Select.Root>
      {#if setup.profile === ID.Generic}<p class="content-meta">
          Works with most servers and online providers{purpose === Purpose.Voice
            ? ", but not for live dictation."
            : "."}
        </p>{/if}
    </div>
  {:else}
    <div>
      <p class="content-value">
        Connected to {endpointHost(setup.address) || setup.address}
      </p>
      <p class="content-meta mt-0.5">
        {setup.models
          ? "Choose a model."
          : setup.serverLoaded
            ? "It uses the model it already has loaded."
            : "It does not list its models. Enter the name of the one to use."}
      </p>
    </div>
    {#if setup.models}
      {#if setup.models.length > 8}<Input
          type="search"
          aria-label="Search models"
          placeholder="Search {setup.models.length} models…"
          disabled={locked}
          bind:value={query}
        />{/if}
      <div class="server-models" role="radiogroup" aria-label="Model">
        {#each matches as model (model)}
          <label class={["server-model", { chosen: setup.model === model }]}>
            <input
              type="radio"
              name={`${uid}-model`}
              value={model}
              disabled={locked}
              bind:group={setup.model}
            />
            <span class="min-w-0 break-words">{model}</span>
          </label>
        {:else}<p class="content-meta p-3">No model matches.</p>{/each}
      </div>
    {:else if !setup.serverLoaded}
      <Input
        aria-label="Model name"
        class="font-mono"
        placeholder="Model name"
        maxlength={200}
        spellcheck={false}
        autocomplete="off"
        disabled={locked}
        bind:value={setup.model}
      />
    {/if}
    {#if setup.types.length > 1}
      <div class="server-field">
        <p id={`${uid}-type-label`} class="content-value">
          What kind of model is it?
        </p>
        <div
          class="server-models"
          role="radiogroup"
          aria-labelledby={`${uid}-type-label`}
        >
          {#each setup.types as type (type.id)}
            <label class={["server-model", { chosen: setup.type === type.id }]}>
              <input
                type="radio"
                name={`${uid}-model-type`}
                value={type.id}
                disabled={locked}
                bind:group={setup.type}
              />
              <span class="min-w-0"
                >{modelTypeName(type)}{#if purpose === Purpose.Voice && type.capabilities.realtime}<span
                    class="content-meta block">Words appear while you speak.</span
                  >{/if}</span
              >
            </label>
          {/each}
        </div>
        <p class="content-meta">
          Freehand offers more options for the models it knows. You can change
          this later.
        </p>
      </div>
    {/if}
  {/if}
  {#if setup.error}<p class="text-xs text-destructive" role="alert">
      {setup.error}
    </p>{/if}
  <div class="server-footer">
    {#if setup.phase === "model" || setup.phase === "saving"}
      <Button
        variant="ghost"
        disabled={locked}
        onclick={() => setup.back()}><ArrowLeftIcon />Change server</Button
      >
    {:else}
      {#if onBack}<Button variant="ghost" disabled={setup.busy} onclick={onBack}
          ><ArrowLeftIcon />Back</Button
        >{/if}
      {#if onManual}<Button
          variant="ghost"
          disabled={setup.busy}
          onclick={onManual}>Enter details without checking</Button
        >{/if}
    {/if}
    <Button
      type="submit"
      class="ml-auto"
      disabled={locked ||
        (setup.phase === "address" ? !setup.canCheck : !setup.complete)}
    >
      {#if setup.busy}<LoaderCircleIcon
          class="motion-safe:animate-spin"
        />{/if}
      {setup.phase === "checking"
        ? "Connecting…"
        : setup.phase === "saving"
          ? "Saving…"
          : setup.phase === "model"
            ? finishLabel
            : purpose
              ? "Connect"
              : "Connect and save"}
    </Button>
  </div>
</form>

<style>
  .server-card {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    border: 1px solid var(--hairline);
    border-radius: var(--radius-lg);
    background: var(--card);
    padding: 1rem;
  }
  .server-field {
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
  }
  .server-models {
    max-height: 17rem;
    overflow-y: auto;
    border: 1px solid var(--hairline);
    border-radius: var(--radius-md);
  }
  .server-model {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.625rem 0.75rem;
    font-size: 13px;
    cursor: pointer;
  }
  .server-model + .server-model {
    border-top: 1px solid var(--hairline);
  }
  .server-model:hover {
    background: var(--subtle-fill-hover);
  }
  .server-model.chosen {
    background: var(--subtle-fill);
  }
  .server-model:has(input:focus-visible) {
    outline: 2px solid var(--ring);
    outline-offset: -2px;
  }
  .server-model input {
    accent-color: var(--primary);
  }
  .server-footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    padding-top: 0.875rem;
    border-top: 1px solid var(--hairline);
  }
</style>
