<script lang="ts">
  import Disclosure from "$lib/components/common/Disclosure.svelte";
  import type { Snippet } from "svelte";
  import CheckIcon from "@lucide/svelte/icons/check";
  import AudioLinesIcon from "@lucide/svelte/icons/audio-lines";
  import ListChecksIcon from "@lucide/svelte/icons/list-checks";
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import CircleAlertIcon from "@lucide/svelte/icons/circle-alert";
  import ShortcutKeys from "$lib/components/common/ShortcutKeys.svelte";
  import PaneHeader from "$lib/components/home/PaneHeader.svelte";
  import { Button } from "$lib/components/ui/button";
  import type { SettingsSectionID } from "$lib/navigation";
  import type { Readiness, ReadinessStep } from "$lib/utils/readiness";
  import { nextReadinessAction } from "$lib/utils/readinessPresentation";

  let {
    readiness,
    serverControls,
    reuse,
    onReuse,
    hasConnections = true,
    localSetup,
    local = "checking",
    settingUp = false,
    serverSetup,
    connecting = $bindable(false),
    task = "voice",
    embedded = false,
    testing = false,
    completing = false,
    saving = false,
    onTestConnection,
    onComplete,
    onDismiss,
    onOpenSettings,
  }: {
    readiness: Readiness;
    serverControls?: Snippet;
    /** The other workflow's server, offered before starting from nothing. */
    reuse?: { name: string; model: string; from: string } | null;
    onReuse?: () => void;
    /** Without a saved connection there is nothing to pick from. */
    hasConnections?: boolean;
    /** Choosing, downloading and starting a model on this computer. */
    localSetup?: Snippet;
    local?: "checking" | "available" | "unavailable";
    settingUp?: boolean;
    /** Address, key and model for a server of the user's own. */
    serverSetup?: Snippet;
    connecting?: boolean;
    task?: "voice" | "file";
    embedded?: boolean;
    testing?: boolean;
    completing?: boolean;
    saving?: boolean;
    onTestConnection: () => void;
    onComplete: () => void;
    onDismiss: () => void;
    onOpenSettings: (section: SettingsSectionID) => void;
  } = $props();
  const configuredServer = $derived(
    readiness.steps.find(
      (step) =>
        step.id === "server" &&
        (readiness.connectionSelected ||
          step.status === "complete" ||
          step.settingsSection === "local-runtime"),
    ),
  );
  const localPending = $derived(
    configuredServer?.settingsSection === "local-runtime" &&
      configuredServer.status !== "complete",
  );
  /** One thing at a time: a local model being chosen or set up is the page. */
  const localFirst = $derived(
    !!localSetup &&
      (settingUp ||
        localPending ||
        (local === "available" && !configuredServer && !reuse)),
  );
  const action = $derived(nextReadinessAction(readiness));
  const remaining = $derived(
    readiness.steps.filter(
      (step) =>
        step.status !== "complete" && (readiness.initialSetup || step.blocking),
    ),
  );
  const complete = $derived(
    readiness.steps.filter((step) => step.status === "complete"),
  );
  const busy = $derived(testing || completing || saving);
  const connectionNeedsAttention = $derived(
    remaining.some((step) =>
      ["server", "credential", "connection"].includes(step.id),
    ),
  );
  const nextIssue = $derived(
    action.kind === "settings"
      ? remaining.find((step) => step.id === action.step)
      : remaining[0],
  );
  const recoveryTitle = $derived(
    action.kind === "settings"
      ? {
          server: "Choose what transcribes your speech",
          credential: "Check your authentication",
          microphone: "Check your microphone",
          shortcut: "Choose a recording shortcut",
          connection: "Check your connection",
        }[action.step]
      : "Connection needs attention",
  );
  // Audio files with nothing selected are at the same first step as dictation,
  // so both use one setup page. Only dictation has a setup to finish.
  const firstUse = $derived(
    readiness.initialSetup || !readiness.connectionSelected,
  );
  const title = $derived(
    firstUse
      ? task === "file"
        ? "Set up file transcription"
        : "Set up dictation"
      : recoveryTitle,
  );
  const hasOptions = $derived(
    (!localFirst &&
      (!!configuredServer || (!!localSetup && local === "available"))) ||
      (!!serverControls && hasConnections && !reuse && !settingUp) ||
      !readiness.initialSetup,
  );
  function proceed() {
    if (busy) return;
    if (action.kind === "complete") onComplete();
    else if (action.kind === "check") onTestConnection();
    else if (action.kind === "settings") onOpenSettings(action.section);
  }
</script>

<section
  class="readiness min-h-0 flex-1 overflow-y-auto"
  aria-label={readiness.initialSetup ? "First-run setup" : "Task recovery"}
>
  {#if !embedded && !firstUse}
    <PaneHeader
      icon={ListChecksIcon}
      {title}
      summary={task === "file"
        ? "Audio-file transcription"
        : "Voice transcription"}
    />
  {/if}
  {#if firstUse}
    <div class="welcome">
      <header class="welcome-header">
        <div class="welcome-mark" aria-hidden="true">
          <AudioLinesIcon class="size-5" />
        </div>
        <div class="min-w-0 space-y-2">
          <h2 class="welcome-title">{title}</h2>
          <p class="welcome-description">
            {connecting && !settingUp
              ? "Use your own speech server or an online provider."
              : settingUp || localPending
              ? "Freehand downloads the model, starts it, and selects it for you."
              : configuredServer
                ? task === "voice"
                  ? "Check your connection and recording settings."
                  : "Check your connection before transcribing audio files."
                : reuse
                  ? `Use the same model as ${reuse.from}, or choose another.`
                  : local === "available"
                    ? "Choose a speech model. It runs on this computer, so your audio stays here."
                    : "Choose a server to turn speech into text."}
          </p>
        </div>
      </header>
      {#if connecting && serverSetup && !settingUp}
        <div class="mt-5">{@render serverSetup()}</div>
      {:else}
      {#if !localFirst && configuredServer}
        <section
          class="welcome-action"
          data-step="next"
          aria-label="Next setup step"
        >
          <p class="content-meta" aria-live="polite">
            {readiness.canComplete
              ? "Connection checks passed."
              : action.kind === "check"
                  ? "Check the connection. No audio will be sent."
                  : (nextIssue?.detail ?? "Choose a server and model.")}
          </p>
          <div class="mt-4 flex flex-wrap items-center gap-2">
            {@render primaryAction()}
          </div>
        </section>
      {/if}
      {#if configuredServer && !localFirst}
        <section
          class="welcome-action"
          data-step="current"
          aria-label="Current server and model"
        >
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="min-w-0 flex-1">
              <p class="content-section-title">Current server and model</p>
              <p class="content-meta mt-1 break-words">
                {configuredServer.summary ?? configuredServer.detail}
              </p>
            </div>
            <Button
              variant="outline"
              disabled={busy}
              onclick={() =>
                onOpenSettings(
                  task === "voice" ? "voice-transcription" : "server",
                )}>Change</Button
            >
          </div>
        </section>
      {/if}
      {#if reuse && onReuse && !configuredServer && !settingUp}
        <section class="local-choice" aria-label="Use the same server">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="min-w-0 flex-1">
              <h3 class="content-section-title">Same as {reuse.from}</h3>
              <p class="content-meta mt-1 break-words">
                {[reuse.name, reuse.model].filter(Boolean).join(" · ")}
              </p>
            </div>
            <Button disabled={busy} onclick={onReuse}>Use {reuse.name}</Button>
          </div>
        </section>
      {/if}
      {#if localFirst && localSetup}
        <div class="mt-5">{@render localSetup()}</div>
      {:else if local === "checking" && !configuredServer && !reuse}
        <p class="content-meta mt-5" role="status">
          Checking what this computer can run…
        </p>
      {/if}
      {#if serverSetup && !settingUp && (!configuredServer || localPending)}
        <div class="server-alternative" data-step="connect-server">
          <div class="min-w-0">
            <p class="content-section-title">
              {localFirst ? "Already have a server?" : "Use a server"}
            </p>
            <p class="content-meta mt-1">
              Connect to your own speech server or an online provider.
            </p>
          </div>
          <Button
            variant={localFirst || reuse ? "outline" : "default"}
            disabled={busy}
            onclick={() => (connecting = true)}>Connect to a server</Button
          >
        </div>
      {/if}
      <div class={["welcome-options", { divided: hasOptions }]}>
        {#if localSetup && local === "available" && !localFirst}
          <Disclosure title="Run a model on this computer">
            <div class="py-2">{@render localSetup()}</div>
          </Disclosure>
        {/if}
        {#if serverControls && hasConnections && !reuse && !settingUp}
          <Disclosure
            title="Server and model"
            description="On your computer, your server, or a provider."
          >
            <div class="py-2">{@render serverControls()}</div>
          </Disclosure>
        {/if}
        {#if !readiness.initialSetup}
          <Button
            variant="ghost"
            size="sm"
            class="my-2"
            disabled={busy}
            onclick={onDismiss}>Back to workspace</Button
          >
        {/if}
        {#if configuredServer && !localFirst}<Disclosure title="Setup details">
            <p class="content-meta py-2">
              Connection checks read server metadata only. Your first
              transcription confirms that the selected model can run.
            </p>
            <div class="divide-y divide-hairline">
              {#each readiness.steps as step (step.id)}{@render readyStep(
                  step,
                )}{/each}
            </div>
          </Disclosure>{/if}
      </div>
      {/if}
    </div>
  {:else}
    <div class="flex w-full max-w-[640px] flex-col gap-4 px-3 py-4">
      {#if embedded}<h2 class="content-section-title">{title}</h2>{/if}
      <section class="settings-group" aria-label="Next setup step">
        <div class="space-y-4 py-3">
          {#each remaining as step (step.id)}
            <div class="flex items-start gap-2.5">
              {#if step.status === "attention"}<CircleAlertIcon
                  class="mt-0.5 size-4 shrink-0 text-warning"
                />
              {:else if step.id === "microphone"}<LoaderCircleIcon
                  class="mt-0.5 size-4 shrink-0 animate-spin text-muted-foreground motion-reduce:animate-none"
                />{/if}
              <div class="min-w-0 flex-1">
                <p class="content-value">{step.label}</p>
                <p class="content-meta mt-1 break-words">{step.detail}</p>
              </div>
              {#if step.settingsSection && !(action.kind === "settings" && action.step === step.id) && step.status === "attention"}
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  aria-label={`Review ${step.label} settings`}
                  onclick={() => onOpenSettings(step.settingsSection!)}
                  >Review</Button
                >
              {/if}
            </div>
          {/each}
        </div>
        <div
          class="flex flex-wrap items-center gap-2 border-t border-hairline py-3"
        >
          {@render primaryAction()}
          <Button variant="ghost" size="sm" disabled={busy} onclick={onDismiss}
            >Back to workspace</Button
          >
        </div>
      </section>
      {#if complete.length}
        <Disclosure
          title={`${complete.length} ${complete.length === 1 ? "check ready" : "checks ready"}`}
          icon={CheckIcon}
          class="border-t border-hairline"
        >
          <div class="divide-y divide-hairline">
            {#each complete as step (step.id)}{@render readyStep(step)}{/each}
          </div>
        </Disclosure>
      {/if}
      {#if connectionNeedsAttention && serverControls}
        <Disclosure
          title="Server and model"
          class="border-t border-hairline"
        >
          {@render serverControls()}
        </Disclosure>
      {/if}
    </div>
  {/if}
</section>

{#snippet primaryAction()}
  <Button
    size={firstUse ? "default" : "sm"}
    disabled={busy || action.kind === "wait"}
    onclick={proceed}
    class="min-w-0"
  >
    {#if busy || action.kind === "wait"}<LoaderCircleIcon
        class="size-4 animate-spin motion-reduce:animate-none"
      />{/if}
    {testing
      ? "Checking connection…"
      : completing
        ? "Finishing…"
        : saving
          ? "Saving settings…"
          : action.label}
  </Button>
{/snippet}

{#snippet readyStep(step: ReadinessStep)}
  <div class="flex items-start gap-3 py-3">
    <div class="min-w-0 flex-1">
      <p class="content-value">{step.label}</p>
      {#if step.id === "shortcut"}<div class="mt-1">
          <ShortcutKeys value={step.detail} label="Toggle recording shortcut" />
        </div>
      {:else}<p class="content-meta mt-1 break-words">{step.detail}</p>{/if}
    </div>
    {#if step.settingsSection}<Button
        variant="ghost"
        size="sm"
        disabled={busy}
        aria-label={`Review ${step.label} settings`}
        onclick={() => onOpenSettings(step.settingsSection!)}>Review</Button
      >{/if}
  </div>
{/snippet}

<style>
  .welcome {
    width: 100%;
    max-width: 42rem;
    margin-inline: auto;
    padding: clamp(1rem, 3cqw, 1.75rem) 1rem;
  }
  .welcome-header {
    display: flex;
    gap: 0.875rem;
    align-items: flex-start;
  }
  .welcome-mark {
    display: flex;
    flex-shrink: 0;
    width: 2.25rem;
    height: 2.25rem;
    align-items: center;
    justify-content: center;
    border-radius: 0.75rem;
    color: var(--accent-text);
    background: var(--subtle-fill);
  }
  .welcome-title {
    font-size: clamp(1.25rem, 3cqw, 1.5rem);
    line-height: 1.25;
    font-weight: 600;
    letter-spacing: -0.025em;
    text-wrap: balance;
  }
  .welcome-description {
    max-width: 52ch;
    font-size: 13px;
    line-height: 1.6;
    color: var(--muted-foreground);
  }
  .local-choice {
    margin-top: 1.25rem;
    padding: 1rem;
    border: 1px solid var(--hairline);
    border-radius: var(--radius-lg);
    background: var(--subtle-fill);
  }
  .server-alternative {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 1rem 0.25rem;
  }
  .welcome-action {
    margin-block: 1.25rem;
  }
  .welcome-options.divided {
    margin-top: 0.75rem;
    border-top: 1px solid var(--hairline);
  }
</style>
