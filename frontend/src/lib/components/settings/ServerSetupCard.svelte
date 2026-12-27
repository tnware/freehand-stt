<script lang="ts">
  import { onDestroy, onMount } from "svelte";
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

  let {
    session,
    purpose,
    disabled = false,
    onBack,
    onDone,
  }: {
    session: Session;
    purpose: Purpose;
    disabled?: boolean;
    onBack?: () => void;
    onDone?: () => void;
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
  // A typed key lives only while this card is on screen.
  onMount(() => Events.On("shell:hidden", () => (setup.apiKey = "")));
  onDestroy(() => setup.clear());

  async function finish() {
    if (await setup.finish()) onDone?.();
  }
  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (locked) return;
    if (setup.phase === "model") return finish();
    query = "";
    // A server with its own model has nothing left to ask.
    if ((await setup.connect()) && setup.serverLoaded) await finish();
  }
</script>

<form class="server-card" aria-label="Connect to a server" onsubmit={submit}>
  {#if setup.phase === "address" || setup.phase === "checking"}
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
          Works with most servers and online providers.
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
    {:else}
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
    {:else if onBack}
      <Button variant="ghost" disabled={setup.busy} onclick={onBack}
        ><ArrowLeftIcon />Back</Button
      >
    {/if}
    <Button
      type="submit"
      class="ml-auto"
      disabled={locked ||
        (setup.phase === "address" ? !setup.canCheck : !setup.model.trim())}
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
            : "Connect"}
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
