<script lang="ts">
  import {
    runtimeSetupGuidance,
    type RuntimeSetupPurpose,
  } from "$lib/utils/runtimeSetupIntent";
  import type { Catalog } from "$bindings/savedconnection";
  import { runtimeDeletionReferences } from "$lib/utils/runtimeDeletion";
  import { onDestroy, type Snippet } from "svelte";
  import {
    ProviderID,
    type BinaryOptions,
    type InstanceStatus,
    type Model,
    type ProviderDescriptor,
  } from "$bindings/managedruntime";
  import DisclosureButton from "$lib/components/common/DisclosureButton.svelte";
  import CheckIcon from "@lucide/svelte/icons/check";
  import { runtimeBinaryContext } from "$lib/utils/runtimeBinaryContext";
  import CpuIcon from "@lucide/svelte/icons/cpu";
  import DownloadIcon from "@lucide/svelte/icons/download";
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import PackageIcon from "@lucide/svelte/icons/package";
  import SlidersHorizontalIcon from "@lucide/svelte/icons/sliders-horizontal";
  import Trash2Icon from "@lucide/svelte/icons/trash-2";
  import WrenchIcon from "@lucide/svelte/icons/wrench";
  import { Button } from "$lib/components/ui/button";
  import { Switch } from "$lib/components/ui/switch";
  import ActionDialog from "$lib/components/common/ActionDialog.svelte";
  import ButtonIcon from "$lib/components/ui/button/ButtonIcon.svelte";
  import RuntimeDownloadSource from "$lib/components/settings/RuntimeDownloadSource.svelte";
  import RuntimeStatus from "$lib/components/common/RuntimeStatus.svelte";
  import PaneHeader from "$lib/components/home/PaneHeader.svelte";
  import RuntimeOutputDrawer from "./RuntimeOutputDrawer.svelte";
  import RuntimeModelCatalog from "./RuntimeModelCatalog.svelte";
  import PanelTabs from "$lib/components/shell/PanelTabs.svelte";
  import { getWorkbenchLayout } from "$lib/workbench-layout.svelte";
  import {
    modelSize,
    backendLabel,
    runtimePresentation,
    runtimeModelSelection,
    runtimeModelsDownloaded,
  } from "$lib/utils/managedRuntime";
  import type { ManagedRuntimeState } from "$lib/stores/managed-runtime.svelte";

  let {
    runtime,
    row,
    entry,
    locked = false,
    workBusy = false,
    onOpenConnections,
    notice,
    useAction,
    connectionCatalog,
    setupPurpose,
    onReturnToSetup,
  }: {
    runtime: ManagedRuntimeState;
    row: InstanceStatus | undefined;
    entry: ProviderDescriptor;
    locked?: boolean;
    workBusy?: boolean;
    onOpenConnections: () => void;
    notice?: Snippet;
    useAction?: Snippet;
    connectionCatalog?: Catalog;
    setupPurpose?: RuntimeSetupPurpose;
    onReturnToSetup?: (section: "speech" | "processing") => void;
  } = $props();
  const deletionReferences = $derived(
    runtimeDeletionReferences(connectionCatalog, row?.instance.id ?? ""),
  );
  const uid = $props.id();
  const layout = getWorkbenchLayout();
  const status = $derived(row?.status);
  const instance = $derived(row?.instance);
  let now = $state(Date.now());
  $effect(() => {
    if (status?.state !== "starting") return;
    const timer = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(timer);
  });
  const pending = $derived(runtime.pendingFor(instance?.id ?? entry.id));
  const view = $derived(runtimePresentation(status, now, pending));
  const running = $derived(status?.state === "running");
  // Keep the catalog visible during acquisition or binary switching.
  const installed = $derived(
    view.installed || (!!status?.backend && status.state !== "not_installed"),
  );
  const busy = $derived(!!instance && runtime.isBusy(instance.id));
  let installing = $state(false);
  const actionLocked = $derived(
    locked ||
      installing ||
      workBusy ||
      busy ||
      !entry.supported ||
      status?.supported === false,
  );
  const modelActionsLocked = $derived(actionLocked || !installed || !instance);
  const models = $derived(
    (status?.models?.length ? status.models : (entry.models ?? [])).filter(
      (model) => entry.models?.some((qualified) => qualified.id === model.id),
    ),
  );
  const selectedModel = $derived(
    models.find((model) => model.id === instance?.model),
  );
  const selectedSpeechModel = $derived(
    models.find((model) => model.id === instance?.speechModel),
  );
  const selectedModelsReady = $derived(
    !!instance && runtimeModelsDownloaded(instance, models),
  );
  const missingModel = $derived(
    !selectedModel?.installed ? selectedModel : selectedSpeechModel,
  );
  const identifiers = $derived(
    [
      { label: "Selected model ID", value: instance?.model },
      { label: "Selected speech model ID", value: instance?.speechModel },
      {
        label: "Reported model ID",
        value:
          status?.selectedModel !== instance?.model
            ? status?.selectedModel
            : "",
      },
      {
        label: "Reported speech model ID",
        value:
          status?.selectedSpeechModel !== instance?.speechModel
            ? status?.selectedSpeechModel
            : "",
      },
      { label: "Active API model", value: row?.activeModel || "None" },
      {
        label: "Active speech API model",
        value: instance?.speechModel ? row?.activeSpeechModel || "None" : "",
      },
    ].filter((fact) => fact.value),
  );
  const problem = $derived(
    runtime.errorFor(instance?.id ?? entry.id) || view.error,
  );
  const setup = $derived(
    setupPurpose
      ? runtimeSetupGuidance(setupPurpose, entry, row, pending, problem)
      : null,
  );
  const setupMissingModel = $derived(
    setup?.selected && !setup.selected.installed
      ? setup.selected
      : missingModel,
  );
  const downloadLabel = $derived(
    !!setupMissingModel && setupMissingModel.id === instance?.speechModel
      ? "speech model"
      : setupPurpose === "speech"
        ? "transcription model"
        : setupPurpose === "cleanup"
          ? "cleanup model"
          : "model",
  );
  let modelCatalog: RuntimeModelCatalog | undefined = $state();
  let preferencesOpen = $state(false);
  let sourceOpen = $state(false);
  let manageOpen = $state(false);
  let panelTab = $state("output");
  let panelCollapsed = $state(false);
  let probing = $state(false);
  let installReview = $state(false);
  let recommendation = $state<BinaryOptions | null>(null);
  let binaryChoice = $state("auto");
  type Removal =
    { kind: "files" } | { kind: "instance" } | { kind: "model"; model: Model };
  let confirming = $state<Removal | null>(null);
  let removing = $state(false);
  let removalError = $state("");
  let waitingRemoval = $state<{
    instanceID: string;
    operationID: number;
  } | null>(null);

  function finishRemoval(success: boolean, error = "") {
    waitingRemoval = null;
    removing = false;
    if (success) confirming = null;
    else
      removalError =
        error ||
        "Could not complete removal. Review the runtime status and try again.";
  }
  $effect(() => {
    if (!waitingRemoval) return;
    const current = runtime.statusFor(waitingRemoval.instanceID)?.status;
    const operation = current?.operation;
    if (operation?.id !== waitingRemoval.operationID) {
      finishRemoval(
        false,
        "Runtime status changed. Review it before trying removal again.",
      );
    } else if (operation.outcome !== "running") {
      finishRemoval(
        operation.outcome === "succeeded",
        operation.error || current?.error,
      );
    }
  });
  let alive = true;
  onDestroy(() => {
    alive = false;
  });
  const chosenBackend = $derived(
    binaryChoice === "auto"
      ? (recommendation?.recommendedBackend ?? "")
      : binaryChoice,
  );
  const choiceAvailable = $derived(
    !!recommendation?.supported &&
      !!recommendation.options?.some(
        (option) =>
          option.backend === chosenBackend &&
          option.supported &&
          option.available,
      ),
  );
  const switchable = $derived(
    entry.id === ProviderID.LlamaCPP || entry.id === ProviderID.WhisperCPP,
  );
  const sourceBackend = $derived(
    recommendation ? chosenBackend : (status?.backend ?? ""),
  );

  // The engine only; the model is a separate, later download.
  const downloadBytes = $derived(
    (entry.source?.artifacts ?? [])
      .filter(
        (artifact) =>
          artifact.backend === chosenBackend &&
          artifact.os === recommendation?.os &&
          artifact.architecture === recommendation?.architecture,
      )
      .reduce((total, artifact) => total + artifact.sizeBytes, 0),
  );
  let installedOptions = $state<BinaryOptions | null>(null);
  const binary = $derived(runtimeBinaryContext(status, installedOptions));
  let checkingInstalledOptions = $state(false);
  let installedOptionsAttempted = $state(false);
  async function checkInstalledOptions() {
    if (checkingInstalledOptions) return;
    checkingInstalledOptions = true;
    installedOptionsAttempted = true;
    const options = await runtime.binaryOptions(entry.id);
    if (!alive) return;
    installedOptions = options;
    checkingInstalledOptions = false;
  }
  $effect(() => {
    if (
      preferencesOpen &&
      switchable &&
      installed &&
      !installedOptionsAttempted
    )
      void checkInstalledOptions();
  });

  function reviewInstall() {
    if (actionLocked || runtime.busy || probing || !entry.models?.length)
      return;
    if (switchable) {
      probing = true;
      recommendation = null;
      void runtime
        .binaryOptions(entry.id)
        .then((options) => {
          if (alive) {
            recommendation = options;
            binaryChoice = "auto";
          }
        })
        .finally(() => {
          if (alive) probing = false;
        });
      return;
    }
    installReview = true;
  }
  function confirmInstall(backend?: string) {
    if (
      actionLocked ||
      runtime.busy ||
      probing ||
      !(switchable
        ? recommendation && choiceAvailable && backend === chosenBackend
        : installReview)
    )
      return;
    installing = true;
    void (async () => {
      let target = instance;
      if (!target) {
        const model =
          entry.models?.find((item) => item.recommended) ?? entry.models?.[0];
        if (!model) return;
        target = {
          id: entry.id,
          name: entry.name,
          provider: entry.id,
          model: model.id,
          autoStart: false,
        };
        if (!(await runtime.saveInstance(target))) return;
      }
      if (alive) recommendation = null;
      if (backend) await runtime.installBackend(target.id, backend);
      else await runtime.run(target.id, "Install");
    })().finally(() => {
      if (alive) {
        installing = false;
        installReview = false;
      }
    });
  }
  function act(action: () => Promise<unknown>) {
    if (!actionLocked) void action();
  }
  function dismissRemoval() {
    if (removing) return;
    confirming = null;
    removalError = "";
  }
  async function confirmRemoval() {
    if (!confirming || !instance || removing || actionLocked || running) return;
    const target = confirming,
      id = instance.id;
    const previousOperation = runtime.statusFor(id)?.status.operation?.id ?? 0;
    removing = true;
    removalError = "";
    try {
      const success = await (target.kind === "files"
        ? runtime.run(id, "Remove")
        : target.kind === "instance"
          ? runtime.deleteInstance(id)
          : runtime.removeModel(id, target.model.id));
      if (!alive) return;
      if (!success) {
        finishRemoval(false, runtime.errorFor(id) || runtime.error);
        return;
      }
      // File/model removal bindings acknowledge a background operation. Keep
      // the decision visible until that operation publishes its terminal result.
      const operation = runtime.statusFor(id)?.status.operation;
      const kind = target.kind === "files" ? "remove" : "remove_model";
      if (
        target.kind !== "instance" &&
        operation?.kind === kind &&
        operation.id > previousOperation
      ) {
        waitingRemoval = { instanceID: id, operationID: operation.id };
      } else finishRemoval(true);
    } catch {
      if (alive) finishRemoval(false);
    }
  }
  function restart() {
    if (!instance || actionLocked || !running) return;
    const id = instance.id;
    act(() => runtime.restart(id));
  }
</script>

<div class="flex min-h-0 min-w-0 flex-1 flex-col">
  <PaneHeader title={entry.name} icon={CpuIcon}>
    {#snippet actions()}
      {@render useAction?.()}
      {#if busy && instance}
        <Button
          variant="outline"
          size="xs"
          aria-label="Cancel operation"
          disabled={pending === "Cancelling"}
          onclick={() => void runtime.cancel(instance.id)}>Cancel</Button
        >
      {:else if installed && instance}
        {#if running}<Button
            variant="outline"
            size="xs"
            disabled={actionLocked}
            onclick={restart}>Restart</Button
          >{/if}
        {#if setup?.chooseModel}
          <Button
            variant="outline"
            size="xs"
            disabled={actionLocked}
            onclick={() => void modelCatalog?.focusRole(setup!.role)}
            >Choose {setup.label} model</Button
          >
        {:else if !running && !selectedModelsReady}
          <Button
            size="xs"
            aria-label={setup
              ? `Download selected ${downloadLabel}`
              : "Download selected model"}
            disabled={actionLocked || !setupMissingModel}
            onclick={() =>
              setupMissingModel &&
              act(() =>
                runtime.downloadModel(instance.id, setupMissingModel.id),
              )}><DownloadIcon class="size-3" />Download {downloadLabel}</Button
          >
        {:else}
          <Button
            variant={running ? "outline" : "default"}
            size="xs"
            disabled={actionLocked}
            onclick={() =>
              act(() => runtime.run(instance.id, running ? "Stop" : "Start"))}
            >{running ? "Stop" : "Start"}</Button
          >
        {/if}
      {/if}
    {/snippet}
  </PaneHeader>
  {@render notice?.()}
  {#if installed}
  <div
    class="workbench-toolbar runtime-toolbar"
    role="group"
    aria-label="Runtime status and actions"
  >
    <div class="runtime-toolbar-state">
      <RuntimeStatus
        {view}
        {problem}
        badge
        label={status
          ? view.label
          : entry.supported
            ? "Not installed"
            : "Unavailable"}
      />
      {#if binary.currentID}
        <span
          class="min-w-0 truncate text-xs text-secondary-foreground"
          title={`${binary.currentLabel}: ${binary.current}`}
        >
          {binary.current}
        </span>
      {/if}
      {#if binary.version}
        <span
          class="runtime-toolbar-version truncate font-mono text-xs text-ink-quiet"
          title={`Installed version: ${binary.version}`}>{binary.version}</span
        >
      {/if}
    </div>
    <div class="runtime-toolbar-actions">
      {#if layout && instance}
        <Button
          variant="ghost"
          size="xs"
          disabled={!layout.bottomAvailable.current}
          title={!layout.bottomAvailable.current
            ? "Increase window height to show the bottom panel"
            : undefined}
          onclick={() => layout.showOutput(instance.id)}>View output</Button
        >
      {/if}
      <Button variant="ghost" size="xs" onclick={onOpenConnections}
        >Open Connections</Button
      >
    </div>
  </div>
  {/if}
  <div class="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain px-3">
    {#if setup}
      <section
        class="space-y-2 border-b border-hairline py-3"
        aria-label={`Local ${setup.label} setup guidance`}
      >
        <p class="content-kicker">Local {setup.label} setup</p>
        <h3 class="content-section-title">{setup.next}</h3>
        <p class="content-meta">{setup.detail}</p>
        {#if onReturnToSetup}
          <Button
            variant="outline"
            size="xs"
            onclick={() => onReturnToSetup?.(setup.section)}
            >Return to {setup.settingsLabel}</Button
          >
        {/if}
      </section>
    {/if}
    {#if busy || view.completion || problem}
      <div
        class="space-y-1.5 border-b border-hairline py-3"
        role="status"
        aria-label="Runtime operation"
      >
        {#if busy}
          <p
            class="flex items-start gap-2 text-[12px] text-secondary-foreground"
          >
            <LoaderCircleIcon
              class="mt-0.5 size-3.5 shrink-0 motion-safe:animate-spin"
              aria-hidden="true"
            />
            <span class="min-w-0 break-words"
              >{view.startup || view.activity}{view.operationModel
                ? ` · ${view.operationModel}`
                : ""}{view.transferred ? ` · ${view.transferred}` : ""}</span
            >
          </p>
          {#if view.percent !== null}<progress
              class="h-1.5 w-full accent-primary"
              max="100"
              value={view.percent}
              aria-label="Runtime operation progress"
            ></progress>{/if}
        {:else if view.completion && !problem}<p
            class="text-[12px] text-secondary-foreground"
          >
            {view.operationModel
              ? `${view.operationModel}: `
              : ""}{view.completion}
          </p>{/if}
        {#if problem}<p
            class="break-words text-[12px] text-destructive"
            role="alert"
          >
            {problem}
          </p>{/if}
        {#if instance && runtime.canRetry(instance.id) && !busy}<Button
            variant="outline"
            size="xs"
            disabled={actionLocked}
            onclick={() => act(() => runtime.retry(instance.id))}>Retry</Button
          >{/if}
      </div>
    {/if}
    {#if !installed}
      <div class="runtime-install">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="min-w-0 flex-[1_1_12rem]">
            <p class="content-section-title">
              {entry.supported
                ? busy
                  ? "Installation in progress"
                  : `Install ${entry.name}`
                : "Unavailable on this machine"}
            </p>
            <p class="content-meta mt-0.5">
              {entry.unavailableReason ||
                (entry.supported
                  ? "Not installed yet. Freehand checks this computer first and shows you the download before it starts."
                  : "Choose a supported runtime or connect to a speech server.")}
            </p>
          </div>
          {#if entry.supported && !recommendation}
            <Button
              size="sm"
              disabled={actionLocked ||
                probing ||
                runtime.busy ||
                !entry.models?.length}
              onclick={reviewInstall}
              ><DownloadIcon class="size-3" />{probing
                ? "Checking…"
                : "Install"}</Button
            >
          {:else if !entry.supported}<Button variant="outline" size="sm" onclick={onOpenConnections}
              >Use a connection</Button
            >{/if}
        </div>
        {#if probing}<p class="text-xs text-ink-quiet" role="status">
            Checking host binary options · no files are downloaded
          </p>{/if}
        {#if recommendation}
          <section
            class="border-t border-hairline pt-3"
            aria-label="Runtime binary recommendation"
          >
            <p class="content-section-title">
              Recommended: {backendLabel(recommendation.recommendedBackend)}
            </p>
            <p class="content-meta mt-0.5">{recommendation.reason}</p>
            <div class="mt-2.5 flex flex-wrap gap-1.5">
              <Button
                variant={binaryChoice === "auto" ? "soft" : "outline"}
                size="sm"
                aria-pressed={binaryChoice === "auto"}
                disabled={actionLocked}
                onclick={() => (binaryChoice = "auto")}
                >Auto (recommended)</Button
              >
              {#each recommendation.options ?? [] as option (option.backend)}<Button
                  variant={binaryChoice === option.backend ? "soft" : "outline"}
                  size="sm"
                  aria-pressed={binaryChoice === option.backend}
                  disabled={actionLocked ||
                    !option.supported ||
                    !option.available}
                  title={option.reason}
                  onclick={() => (binaryChoice = option.backend)}
                  >{backendLabel(option.backend)}</Button
                >{/each}
            </div>
            <div class="mt-3 flex flex-wrap items-center gap-2">
              <p class="mr-auto text-xs text-ink-quiet">
                {downloadBytes
                  ? `${modelSize(downloadBytes)} download, plus the model you choose next.`
                  : "You choose a model to download next."}
              </p>
              <Button
                variant="outline"
                size="sm"
                onclick={() => (recommendation = null)}>Not now</Button
              ><Button
                size="sm"
                disabled={actionLocked || runtime.busy || !choiceAvailable}
                onclick={() => confirmInstall(chosenBackend)}
                >Download and install</Button
              >
            </div>
          </section>
        {/if}
      </div>
    {/if}
    <RuntimeModelCatalog
      bind:this={modelCatalog}
      preferredRole={setup?.role}
      {models}
      {entry}
      {row}
      {installed}
      {busy}
      {view}
      locked={modelActionsLocked}
      cancelling={runtime.pendingFor(instance?.id ?? "") === "Cancelling"}
      onRefresh={() => {
        if (instance && installed)
          act(() => runtime.run(instance.id, "RefreshCatalog"));
      }}
      onGet={(model) => {
        if (instance && installed && !running)
          act(() => runtime.downloadModel(instance.id, model.id));
      }}
      onSelect={(model) => {
        if (instance && installed && !running)
          act(() =>
            runtime.saveInstance(runtimeModelSelection(instance, model)),
          );
      }}
      onDisableSpeech={() => {
        if (instance && installed && !running)
          act(() => runtime.saveInstance({ ...instance, speechModel: "" }));
      }}
      onRemove={(model) => {
        if (instance && installed && !running && !actionLocked)
          confirming = { kind: "model", model };
      }}
      onCancel={() => {
        if (instance) void runtime.cancel(instance.id);
      }}
    />
    <section
      class="runtime-settings"
      aria-labelledby={`${uid}-settings-heading`}
    >
      <h3 id={`${uid}-settings-heading`} class="content-kicker mb-2">
        Runtime settings
      </h3>
      <div class="runtime-settings-list">
        {#if instance}
          <DisclosureButton
            title="Runtime preferences"
            icon={SlidersHorizontalIcon}
            summary={instance.autoStart
              ? "starts with Freehand"
              : "manual start"}
            open={preferencesOpen}
            controls={`${uid}-preferencesOpen`}
            onclick={() => (preferencesOpen = !preferencesOpen)}
          />
          <div id={`${uid}-preferencesOpen`} hidden={!preferencesOpen}>
            {#if preferencesOpen}
              <div class="disclosure-body space-y-3 border-b border-hairline">
                <div class="flex items-center justify-between gap-3">
                  <div>
                    <label for={`${uid}-autostart`} class="content-value"
                      >Start when Freehand launches</label
                    >
                    <p class="content-meta mt-1">
                      Uses the selected models. Does not download missing files.
                    </p>
                  </div>
                  <Switch
                    id={`${uid}-autostart`}
                    checked={instance.autoStart}
                    disabled={actionLocked}
                    onCheckedChange={(autoStart) =>
                      act(() =>
                        runtime.saveInstance({ ...instance, autoStart }),
                      )}
                  />
                </div>
                <dl class="grid gap-2" aria-label="Runtime identifiers">
                  {#each identifiers as fact (fact.label)}
                    <div class="min-w-0">
                      <dt class="content-meta">{fact.label}</dt>
                      <dd
                        class="mt-0.5 break-all font-mono text-xs text-secondary-foreground"
                      >
                        {fact.value}
                      </dd>
                    </div>
                  {/each}
                  {#if binary.version}<div>
                      <dt class="content-meta">Installed version</dt>
                      <dd
                        class="mt-0.5 break-all font-mono text-xs text-secondary-foreground"
                      >
                        {binary.version}
                      </dd>
                    </div>{/if}
                </dl>
                {#if instance.speechModel}<p class="content-meta">
                    Start, Stop and Restart affect transcription and speech
                    together.
                  </p>{/if}
                {#if switchable && installed}<fieldset
                    disabled={actionLocked || running}
                  >
                    <legend class="content-section-title mb-2"
                      >Runtime binary</legend
                    >
                    <p
                      class="content-meta mb-2"
                      aria-label="Current runtime backend"
                    >
                      {binary.currentLabel}:
                      <strong class="font-medium text-foreground"
                        >{binary.current}</strong
                      >
                    </p>
                    <div class="flex flex-wrap gap-1.5">
                      {#each binary.choices as option (option.backend)}<Button
                          variant={option.current ? "soft" : "outline"}
                          size="xs"
                          aria-pressed={option.current}
                          title={option.reason}
                          disabled={actionLocked ||
                            running ||
                            checkingInstalledOptions ||
                            !installedOptions?.supported ||
                            !option.supported ||
                            !option.available ||
                            option.current}
                          onclick={() => {
                            if (!running)
                              act(() =>
                                runtime.installBackend(
                                  instance.id,
                                  option.backend,
                                ),
                              );
                          }}>{backendLabel(option.backend)}</Button
                        >{/each}
                    </div>
                  </fieldset>
                  <p class="content-meta" role="status">
                    {checkingInstalledOptions
                      ? "Checking host binary options · no files are downloaded"
                      : installedOptions
                        ? binary.recommendation
                          ? `Recommended for this computer: ${binary.recommendation}.`
                          : "No compatible binary recommendation is available."
                        : "Could not check available binaries. Re-check to try again."}
                  </p>
                  {#if installedOptions?.reason}<p class="content-meta">
                      {installedOptions.reason}
                    </p>{/if}
                  <Button
                    variant="outline"
                    size="xs"
                    disabled={checkingInstalledOptions || actionLocked}
                    onclick={() => void checkInstalledOptions()}
                    >Re-check binary options</Button
                  >
                  <p class="content-meta">
                    {#if running}Stop to change binary.
                    {/if}Switching downloads the selected binary and keeps
                    models and saved Connections.
                  </p>{/if}
                <p class="content-meta">
                  Stopping or removing files keeps saved Connections selected.
                  There is no automatic fallback.
                </p>
              </div>
            {/if}
          </div>
        {/if}
        {#if entry.source}
          <DisclosureButton
            title="Binary download source"
            icon={PackageIcon}
            summary="official release · checksum pinned"
            open={sourceOpen}
            controls={`${uid}-sourceOpen`}
            onclick={() => (sourceOpen = !sourceOpen)}
          />
          <div id={`${uid}-sourceOpen`} hidden={!sourceOpen}>
            {#if sourceOpen}<div
                class="disclosure-body border-b border-hairline"
              >
                <RuntimeDownloadSource
                  source={entry.source}
                  backend={sourceBackend}
                />
              </div>{/if}
          </div>
        {/if}
        {#if instance}
          <DisclosureButton
            title="Manage runtime"
            icon={WrenchIcon}
            summary="remove files · delete entry"
            open={manageOpen}
            controls={`${uid}-manageOpen`}
            onclick={() => (manageOpen = !manageOpen)}
          />
          <div id={`${uid}-manageOpen`} hidden={!manageOpen}>
            {#if manageOpen}<div
                class="disclosure-body flex flex-wrap gap-1.5 border-b border-hairline"
              >
                <Button
                  variant="outline"
                  size="xs"
                  disabled={actionLocked || running || !installed}
                  onclick={() => (confirming = { kind: "files" })}
                  ><Trash2Icon class="size-3" />Remove downloaded files</Button
                ><Button
                  variant="outline"
                  size="xs"
                  class="text-destructive"
                  disabled={actionLocked || running}
                  onclick={() => (confirming = { kind: "instance" })}
                  >Delete runtime</Button
                >
              </div>{/if}
          </div>
        {/if}
      </div>
    </section>
  </div>
  {#if !layout}
    <div
      class="flex shrink-0 flex-col border-t border-hairline"
      class:h-56={!panelCollapsed}
    >
      <PanelTabs
        tabs={[{ id: "output", label: "Runtime output" }]}
        bind:active={panelTab}
        bind:collapsed={panelCollapsed}
        note="memory only · not written to disk"
      />
      {#if !panelCollapsed}<RuntimeOutputDrawer
          instanceID={instance?.id ?? ""}
        />{/if}
    </div>
  {/if}
</div>
<ActionDialog
  open={installReview}
  title={`Install ${entry.name}?`}
  description="Downloads the runtime software for this machine. Model files are downloaded separately, and nothing starts automatically."
  icon={DownloadIcon}
  busy={installing}
  ondismiss={() => (installReview = false)}
>
  <p class="text-sm">Version {entry.version}</p>
  {#if entry.source}
    <RuntimeDownloadSource source={entry.source} />
    <p class="text-xs text-muted-foreground">
      Release builds are listed for reference. The installer chooses the
      supported build for this machine and verifies its checksum.
    </p>
  {/if}
  <p class="text-sm">Next: download a model, then start the runtime.</p>
  {#snippet actions()}
    <Button
      variant="outline"
      data-dialog-initial-focus
      disabled={installing}
      onclick={() => (installReview = false)}>Not now</Button
    >
    <Button
      disabled={actionLocked || runtime.busy}
      onclick={() => confirmInstall()}>Download and install</Button
    >
  {/snippet}
</ActionDialog>
<ActionDialog
  open={confirming !== null}
  busy={removing}
  icon={Trash2Icon}
  tone="danger"
  title={confirming?.kind === "model"
    ? `Delete model: ${confirming.model.name}?`
    : confirming?.kind === "files"
      ? `Remove runtime files: ${instance?.name}?`
      : `Delete runtime instance: ${instance?.name}?`}
  description={confirming?.kind === "model"
    ? "Deletes this downloaded model. If selected, this Connection becomes unavailable until you download it again or select another model."
    : confirming?.kind === "files"
      ? "Deletes this runtime's binary and downloaded models. The instance and its saved Connections remain for repair. Other installations are untouched."
      : "Deletes the runtime entry and its built-in connection. Downloaded files remain; remove runtime files separately if wanted."}
  error={removalError}
  ondismiss={dismissRemoval}
>
  {#if confirming?.kind === "instance"}
    {#if deletionReferences.workflows.length}
      <p class="text-sm">
        Choose another connection in these workflows before deleting:
        {deletionReferences.workflows.join(", ")}.
      </p>
    {/if}
    {#if deletionReferences.connections.length}
      <p class="text-sm">
        In Connections, delete or change the runtime target of these custom
        saved connections first: {deletionReferences.connections.join(", ")}.
      </p>
    {/if}
    <p class="text-sm text-muted-foreground">
      The built-in connection is removed automatically. You do not need to
      delete it in Connections. Deletion will not switch workflows for you.
    </p>
  {/if}
  {#snippet actions()}
    <Button
      variant="outline"
      disabled={removing}
      data-dialog-initial-focus
      onclick={dismissRemoval}>Cancel</Button
    >
    <Button
      variant="destructive"
      disabled={removing || actionLocked || running}
      onclick={confirmRemoval}
    >
      <ButtonIcon icon={Trash2Icon} busy={removing} />
      {removing
        ? "Removing…"
        : confirming?.kind === "model"
          ? "Delete model"
          : confirming?.kind === "files"
            ? "Remove runtime files"
            : "Delete runtime"}
    </Button>
  {/snippet}
</ActionDialog>

<style>
  .runtime-install {
    display: flex;
    flex-direction: column;
    gap: 14px;
    margin-block: 16px 8px;
    padding: 16px;
    border: 1px solid var(--hairline);
    border-radius: var(--radius-lg);
    background: var(--well);
  }
  .runtime-toolbar {
    flex-wrap: nowrap;
    gap: 8px;
    padding-block: 6px;
  }
  .runtime-toolbar-state {
    display: flex;
    min-width: 0;
    flex: 1;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 10px;
  }
  .runtime-toolbar-actions {
    display: flex;
    flex: none;
    align-items: center;
    gap: 4px;
  }
  .runtime-toolbar-version {
    display: none;
    max-width: 120px;
  }
  @media (min-width: 1000px) {
    .runtime-toolbar-version {
      display: inline;
    }
  }
  .runtime-settings {
    margin-top: 24px;
    padding-block: 16px 24px;
    border-top: 1px solid var(--hairline);
  }
  .runtime-settings-list {
    padding-inline: 4px;
  }
  .runtime-settings-list :global(.disclosure-trigger) {
    border-bottom: 0;
    border-radius: 4px;
  }
  .runtime-settings-list :global(.disclosure-trigger[aria-expanded="true"]) {
    background: var(--secondary);
  }
  .runtime-settings-list :global(.disclosure-body) {
    margin-bottom: 12px;
    border-bottom: 0;
  }
</style>
