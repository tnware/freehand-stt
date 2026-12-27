<script lang="ts">
  import { onMount } from "svelte";
  import type { ProviderDescriptor } from "$bindings/managedruntime";
  import CheckIcon from "@lucide/svelte/icons/check";
  import CircleAlertIcon from "@lucide/svelte/icons/circle-alert";
  import DownloadIcon from "@lucide/svelte/icons/download";
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import PlayIcon from "@lucide/svelte/icons/play";
  import { Button } from "$lib/components/ui/button";
  import { Switch } from "$lib/components/ui/switch";
  import type { Session } from "$lib/stores/session.svelte";
  import {
    localSetupOption,
    localSetupOptions,
    localSetupPlan,
    modelTask,
    planAction,
    planSize,
    type LocalSetupPlan,
    type LocalSetupTask,
  } from "$lib/utils/localSetupPlan";
  import {
    backendLabel,
    modelSize,
    runtimePresentation,
  } from "$lib/utils/managedRuntime";

  let {
    session,
    task,
    entry,
    chosen = $bindable(""),
    use = true,
    disabled = false,
    label = "Local speech setup",
    onBrowse,
  }: {
    session: Session;
    task: LocalSetupTask;
    /** Limits the choice to one engine and shows which build it installs. */
    entry?: ProviderDescriptor;
    chosen?: string;
    /** Whether finishing also selects the model for the task. */
    use?: boolean;
    disabled?: boolean;
    label?: string;
    onBrowse?: () => void;
  } = $props();

  const uid = $props.id();
  const setup = $derived(session.localSetup);
  const runtime = $derived(session.runtime);
  const starters = $derived(
    localSetupOptions(entry ? [entry] : runtime.providers, task),
  );
  // The full list of one engine can add its own pick to the starting points.
  const options = $derived.by(() => {
    if (!entry || !chosen || starters.some((option) => option.id === chosen))
      return starters;
    const model = entry.models?.find(
      (item) => `${entry.id}/${item.id}` === chosen,
    );
    return model ? [...starters, localSetupOption(entry, model, task)] : starters;
  });
  const existing = $derived(
    options.find((option) =>
      runtime.instances.some(
        (row) =>
          row.instance.provider === option.provider.id &&
          (row.instance.speechModel === option.model.id ||
            row.instance.model === option.model.id),
      ),
    ),
  );
  const selected = $derived(
    options.find((option) => option.id === chosen) ?? existing ?? options[0],
  );
  let backend = $state("");
  let autoStart = $state(true);
  onMount(() => void setup.checkComputer());
  const plan = $derived(
    selected
      ? localSetupPlan(
          selected,
          runtime.instances,
          setup.optionsFor(selected.provider),
          {
            // One engine's list can mix tasks; the chosen model decides.
            task: use ? modelTask(selected.model, task) : null,
            backend: entry ? backend : "",
            autoStart,
          },
        )
      : null,
  );
  const size = $derived(plan ? planSize(plan) : "");
  /** Everything the size covers beyond the model that was picked. */
  const extras = $derived(
    plan
      ? [
          ...(plan.installEngine ? [plan.provider.name] : []),
          ...plan.downloads
            .filter((model) => model.id !== selected?.model.id)
            .map((model) => model.name),
        ].join(" and ")
      : "",
  );
  const engine = $derived(entry ? setup.optionsFor(entry) : null);
  const builds = $derived(
    engine?.provider === entry?.id
      ? (engine?.options?.filter((option) => option.supported) ?? [])
      : [],
  );
  const locked = $derived(
    disabled || runtime.busy || runtime.loading || session.editor.saving,
  );

  let now = $state(Date.now());
  $effect(() => {
    if (!setup.running) return;
    const timer = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(timer);
  });
  const view = $derived(
    runtimePresentation(
      runtime.statusFor(setup.instanceID)?.status,
      now,
      runtime.pendingFor(setup.instanceID),
    ),
  );
  /** Rebuilt from what is installed now, so finished steps are not repeated. */
  function retry(failed: LocalSetupPlan) {
    const model = failed.provider.models?.find(
      (item) => item.id === (failed.speechModel || failed.model),
    );
    if (!model) return setup.clear();
    void setup.run(
      localSetupPlan(
        { provider: failed.provider, model },
        runtime.instances,
        setup.optionsFor(failed.provider),
        {
          task: failed.task,
          backend: failed.backend,
          autoStart: failed.autoStart,
          ...(failed.update ? { update: true, start: failed.start } : {}),
        },
      ),
    );
  }
</script>

{#if setup.phase !== "idle" && setup.plan}
  {@const target = setup.plan}
  <section class="setup-card" aria-label="Local setup progress">
    <h3 class="content-section-title">
      {setup.running
        ? target.update
          ? `Updating ${target.provider.name}`
          : `Setting up ${target.provider.models?.find((model) => model.id === (target.speechModel || target.model))?.name ?? target.provider.name}`
        : target.update
          ? "Update stopped"
          : "Setup stopped"}
    </h3>
    <p class="content-meta mt-1">
      {setup.stopping
        ? "Stopping and putting things back…"
        : setup.running
          ? "You can keep using Freehand. This finishes on its own."
          : target.stopFirst &&
              runtime.statusFor(setup.instanceID)?.status.state === "running"
            ? "Anything already downloaded is kept, and your earlier model is back in use."
            : "Anything already downloaded is kept."}
    </p>
    <ol class="setup-steps">
      {#each setup.steps as step, index (index)}
        {@const done = index < setup.current}
        {@const active = index === setup.current}
        <li aria-current={active ? "step" : undefined} class:waiting={!done && !active}>
          <span class="setup-mark" aria-hidden="true">
            {#if done}<CheckIcon class="size-4 text-success" />
            {:else if active && setup.running}<LoaderCircleIcon
                class="size-4 motion-safe:animate-spin"
              />
            {:else if active}<CircleAlertIcon class="size-4 text-destructive" />
            {:else}<span class="setup-dot"></span>{/if}
          </span>
          <div class="min-w-0 flex-1">
            <p class="content-value">{step.label}</p>
            {#if active && setup.running && step.id !== "use"}
              {#if view.percent !== null}<progress
                  class="mt-2"
                  max="100"
                  value={view.percent}
                  aria-label={step.label}
                ></progress>{/if}
              <p class="content-meta mt-1" role="status">
                {step.id === "start"
                  ? "Loading the model. This can take a minute the first time."
                  : view.percent === null
                    ? view.activity.startsWith("Verifying")
                      ? "Checking the files…"
                      : "Getting ready…"
                    : view.percent >= 100
                      ? "Unpacking and checking the files…"
                    : [view.transferred, `${view.percent}%`]
                        .filter(Boolean)
                        .join(" · ")}
              </p>
            {:else if active && setup.error}
              <p class="mt-1 break-words text-xs text-destructive" role="alert">
                {setup.error}
              </p>
            {/if}
          </div>
        </li>
      {/each}
    </ol>
    <div class="setup-footer">
      {#if setup.running}
        <Button
          class="ml-auto"
          variant="outline"
          disabled={setup.stopping}
          onclick={() => void setup.cancel()}>Cancel</Button
        >
      {:else}
        <Button class="ml-auto" variant="outline" onclick={() => setup.clear()}
          >{target.update ? "Close" : "Choose another model"}</Button
        >
        <Button disabled={locked} onclick={() => retry(target)}>Try again</Button>
      {/if}
    </div>
  </section>
{:else if selected && plan}
  <section class="setup-card" aria-label={label}>
    <div class="setup-options" role="radiogroup" aria-label="Model">
      {#each options as option (option.id)}
        {@const on = option.id === selected.id}
        {@const installed = runtime.instances.some(
          (row) =>
            row.instance.provider === option.provider.id &&
            row.status.models?.some(
              (model) => model.id === option.model.id && model.installed,
            ),
        )}
        <label class="setup-option" class:chosen={on}>
          <input
            type="radio"
            name={`${uid}-model`}
            value={option.id}
            checked={on}
            {disabled}
            onchange={() => (chosen = option.id)}
          />
          <span class="min-w-0 flex-1">
            <span class="flex flex-wrap items-center gap-x-2">
              <span class="content-value">{option.model.name}</span>
              {#if option.recommended && options.length > 1}<span
                  class="setup-tag">Recommended</span
                >{/if}
            </span>
            <span class="content-meta mt-0.5 block">{option.summary}</span>
          </span>
          <span class="content-meta shrink-0 tabular-nums"
            >{installed
              ? "Downloaded"
              : modelSize(option.model.sizeBytes)}</span
          >
        </label>
      {/each}
    </div>
    {#if entry && plan.installEngine && builds.length > 1}
      <div class="setup-row">
        <div class="min-w-0">
          <p class="content-value">Run it on</p>
          {#if engine?.reason}<p class="content-meta mt-0.5">
              {engine.reason}
            </p>{/if}
        </div>
        <div class="flex flex-wrap gap-1.5" role="group" aria-label="Run it on">
          {#each builds as build (build.backend)}
            {@const on = plan.backend === build.backend}
            <Button
              variant={on ? "soft" : "outline"}
              size="sm"
              aria-pressed={on}
              disabled={disabled || !build.available}
              title={build.reason}
              onclick={() => (backend = build.backend)}
              >{backendLabel(build.backend)}</Button
            >
          {/each}
        </div>
      </div>
    {/if}
    <div class="setup-row">
      <label for={`${uid}-autostart`} class="content-value"
        >Start it when Freehand opens</label
      >
      <Switch id={`${uid}-autostart`} bind:checked={autoStart} {disabled} />
    </div>
    <div class="setup-footer">
      <p class="content-meta mr-auto">
        {#if size}{size} to download{extras
            ? `, including ${extras}`
            : ""}.{:else}Already downloaded.{/if}
        {#if plan.stopFirst}The model in use now stops until this finishes.{/if}
      </p>
      <Button disabled={locked} onclick={() => void setup.run(plan)}>
        {#if plan.totalBytes}<DownloadIcon />{:else}<PlayIcon />{/if}
        {planAction(plan)}
      </Button>
    </div>
  </section>
  {#if onBrowse}<button
      type="button"
      class="mt-2.5 text-xs text-muted-foreground underline-offset-4 hover:underline"
      onclick={onBrowse}>See all models</button
    >{/if}
{/if}

<style>
  .setup-card {
    border: 1px solid var(--hairline);
    border-radius: var(--radius-lg);
    background: var(--card);
    padding: 1rem;
  }
  .setup-options {
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
  }
  .setup-option {
    display: flex;
    align-items: flex-start;
    gap: 0.75rem;
    padding: 0.75rem;
    border: 1px solid var(--hairline);
    border-radius: var(--radius-md);
    cursor: pointer;
  }
  .setup-option:hover {
    background: var(--subtle-fill-hover);
  }
  .setup-option.chosen {
    border-color: var(--primary);
    background: var(--subtle-fill);
  }
  .setup-option:has(input:focus-visible) {
    outline: 2px solid var(--ring);
    outline-offset: 1px;
  }
  .setup-option input {
    margin-top: 0.2rem;
    accent-color: var(--primary);
  }
  .setup-tag {
    border: 1px solid var(--hairline);
    border-radius: 0.375rem;
    padding: 0 0.375rem;
    color: var(--secondary-foreground);
    font-size: 11px;
    line-height: 1.5;
  }
  .setup-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem 1rem;
    padding: 0.875rem 0.125rem 0;
  }
  .setup-footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    margin-top: 0.875rem;
    padding-top: 0.875rem;
    border-top: 1px solid var(--hairline);
  }
  .setup-steps {
    display: flex;
    flex-direction: column;
    gap: 0.875rem;
    margin-top: 1rem;
  }
  .setup-steps li {
    display: flex;
    gap: 0.75rem;
  }
  .setup-steps .waiting {
    opacity: 0.6;
  }
  .setup-mark {
    display: flex;
    width: 1.25rem;
    height: 1.25rem;
    flex: none;
    align-items: center;
    justify-content: center;
  }
  .setup-dot {
    width: 0.375rem;
    height: 0.375rem;
    border-radius: 999px;
    background: var(--muted-foreground);
  }
</style>
