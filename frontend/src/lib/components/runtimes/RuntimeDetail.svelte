<script lang="ts">
  import type { Catalog } from "$bindings/savedconnection";
  import { runtimeDeletionReferences } from "$lib/utils/runtimeDeletion";
  import { onDestroy, untrack, type Snippet } from "svelte";
  import {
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
  import PlayIcon from "@lucide/svelte/icons/play";
  import PackageIcon from "@lucide/svelte/icons/package";
  import SlidersHorizontalIcon from "@lucide/svelte/icons/sliders-horizontal";
  import Trash2Icon from "@lucide/svelte/icons/trash-2";
  import WrenchIcon from "@lucide/svelte/icons/wrench";
  import { Button } from "$lib/components/ui/button";
  import { Switch } from "$lib/components/ui/switch";
  import ActionDialog from "$lib/components/common/ActionDialog.svelte";
  import ButtonIcon from "$lib/components/ui/button/ButtonIcon.svelte";
  import RuntimeDownloadSource from "$lib/components/settings/RuntimeDownloadSource.svelte";
  import Disclosure from "$lib/components/common/Disclosure.svelte";
  import RuntimeStatus from "$lib/components/common/RuntimeStatus.svelte";
  import PaneHeader from "$lib/components/home/PaneHeader.svelte";
  import LocalSetup from "./LocalSetup.svelte";
  import RuntimeUses from "./RuntimeUses.svelte";
  import RuntimeOutputDrawer from "./RuntimeOutputDrawer.svelte";
  import RuntimeModelCatalog from "./RuntimeModelCatalog.svelte";
  import PanelTabs from "$lib/components/shell/PanelTabs.svelte";
  import { getWorkbenchLayout } from "$lib/workbench-layout.svelte";
  import {
    backendLabel,
    runtimeModelRemoval,
    runtimePresentation,
  } from "$lib/utils/managedRuntime";
  import {
    localOptionID,
    localSetupPlan,
    localUpdatePlan,
    modelsInUse,
    planSize,
    taskPurposes,
    type LocalSetupTask,
  } from "$lib/utils/localSetupPlan";
  import type { Session } from "$lib/stores/session.svelte";

  let {
    session,
    row,
    entry,
    locked = false,
    workBusy = false,
    onOpenConnections,
    notice,
    task,
    onOpenTask,
  }: {
    session: Session;
    row: InstanceStatus | undefined;
    entry: ProviderDescriptor;
    locked?: boolean;
    workBusy?: boolean;
    onOpenConnections: () => void;
    notice?: Snippet;
    /** What this engine is most likely wanted for right now. */
    task: LocalSetupTask;
    onOpenTask: (task: LocalSetupTask) => void;
  } = $props();
  const runtime = $derived(session.runtime);
  const setup = $derived(session.localSetup);
  const connectionCatalog = $derived<Catalog | undefined>(
    session.editor.applied?.savedConnections,
  );
  // Installing an engine never takes over a workflow that already has a model.
  const workflowTaken = $derived(
    !!connectionCatalog?.selected?.[taskPurposes[task]],
  );
  let chosen = $state("");
  // "Use" on something already loaded is instant; only real work is a step list.
  const settingUp = $derived(
    setup.phase !== "idle" &&
      setup.plan?.provider.id === entry.id &&
      (setup.phase === "failed" ||
        setup.plan.installEngine ||
        setup.plan.downloads.length > 0 ||
        setup.plan.start),
  );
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
  const firstSetup = $derived(
    settingUp || (!installed && entry.supported && !busy),
  );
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
  const identifiers = $derived(
    [
      { label: "Selected model ID", value: instance?.model },
      { label: "Selected speech model ID", value: instance?.speechModel },
      { label: "Selected cleanup model ID", value: instance?.cleanupModel },
      { label: "Selected speaker model ID", value: instance?.diarizationModel },
      {
        label: "Reported speaker model ID",
        value:
          status?.selectedDiarizationModel !== instance?.diarizationModel
            ? status?.selectedDiarizationModel
            : "",
      },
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
      {
        label: "Reported cleanup model ID",
        value:
          (status?.selectedCleanupModel ?? "") !== (instance?.cleanupModel ?? "")
            ? status?.selectedCleanupModel
            : "",
      },
      { label: "Active API model", value: row?.activeModel || "None" },
      {
        label: "Active speech API model",
        value: instance?.speechModel ? row?.activeSpeechModel || "None" : "",
      },
      {
        label: "Active cleanup API model",
        value: instance?.cleanupModel ? row?.activeCleanupModel || "None" : "",
      },
    ].filter((fact) => fact.value),
  );
  const problem = $derived(
    runtime.errorFor(instance?.id ?? entry.id) || view.error,
  );
  let preferencesOpen = $state(false);
  let sourceOpen = $state(false);
  let manageOpen = $state(false);
  let panelTab = $state("output");
  let panelCollapsed = $state(false);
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
        "Could not complete removal. Try again.";
  }
  $effect(() => {
    if (!waitingRemoval) return;
    const current = runtime.statusFor(waitingRemoval.instanceID)?.status;
    const operation = current?.operation;
    if (operation?.id !== waitingRemoval.operationID) {
      finishRemoval(
        false,
        "Something else changed first. Check it, then try again.",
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
  const switchable = $derived((entry.backends?.length ?? 0) > 1);
  const sourceBackend = $derived(status?.backend ?? "");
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

  const primaryModel = $derived(selectedSpeechModel ?? selectedModel);
  const usedTasks = $derived.by(() => {
    const catalog = session.editor.applied?.savedConnections;
    const connections = catalog?.entries?.filter(
      (item) => instance && item.details.managedInstanceID === instance.id,
    );
    return (Object.keys(taskPurposes) as LocalSetupTask[]).filter((task) =>
      connections?.some(
        (item) => item.id === catalog?.selected?.[taskPurposes[task]],
      ),
    );
  });
  /** One action per model: whatever is missing, then running with it. */
  function useModel(model: Model) {
    if (!installed || !instance) {
      chosen = localOptionID(entry.id, model.id);
      top?.scrollIntoView({ block: "nearest" });
      return;
    }
    if (actionLocked) return;
    void setup.run(
      localSetupPlan({ provider: entry, model }, runtime.instances, null, {
        autoStart: instance.autoStart,
      }),
    );
  }
  const startPlan = $derived(
    installed && !running && primaryModel && instance
      ? localSetupPlan(
          { provider: entry, model: primaryModel },
          runtime.instances,
          null,
          { autoStart: instance.autoStart },
        )
      : null,
  );
  const updatePlan = $derived(
    installed && !busy
      ? localUpdatePlan(entry, row, setup.optionsFor(entry))
      : null,
  );
  // Only to say how large the update is. Reads hardware metadata.
  const updatable = $derived(!!updatePlan);
  $effect(() => {
    if (updatable) untrack(() => void setup.checkComputer());
  });
  let top: HTMLDivElement | undefined = $state();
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
      {#if busy && instance && !settingUp}
        <Button
          variant="outline"
          size="xs"
          aria-label="Cancel operation"
          disabled={pending === "Cancelling"}
          onclick={() => void runtime.cancel(instance.id)}>Cancel</Button
        >
      {:else if running && instance}
        <Button
          variant="outline"
          size="xs"
          disabled={actionLocked}
          onclick={restart}>Restart</Button
        >
        <Button
          variant="outline"
          size="xs"
          disabled={actionLocked}
          onclick={() => act(() => runtime.run(instance.id, "Stop"))}
          >Stop</Button
        >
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
    </div>
  </div>
  {/if}
  <div class="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain px-3">
    <div bind:this={top}></div>
    {#if !settingUp && (busy || problem)}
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
              class="w-full"
              max="100"
              value={view.percent}
              aria-label="Runtime operation progress"
            ></progress>{/if}
        {/if}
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
    {#if firstSetup}
      <div class="runtime-next">
        <LocalSetup
          {session}
          {entry}
          bind:chosen
          {task}
          use={!workflowTaken}
          disabled={locked || workBusy}
          label={`Set up ${entry.name}`}
        />
      </div>
    {:else if !entry.supported}
      <section class="runtime-card" aria-label="Runtime availability">
        <div class="min-w-0 flex-1">
          <p class="content-section-title">Unavailable on this computer</p>
          <p class="content-meta mt-0.5">
            {entry.unavailableReason ||
              "Choose another engine, or use a speech server."}
          </p>
        </div>
        <Button variant="outline" size="sm" onclick={onOpenConnections}
          >Use a server</Button
        >
      </section>
    {:else if startPlan && !busy}
      <section class="runtime-card" aria-label="Next step">
        <div class="min-w-0 flex-1">
          <p class="content-section-title">
            {startPlan.downloads.length
              ? `Download ${startPlan.downloads.map((model) => model.name).join(" and ")}`
              : `${primaryModel?.name} is not running`}
          </p>
          <p class="content-meta mt-0.5">
            {startPlan.downloads.length
              ? `${planSize(startPlan)} to download. It starts when that finishes.`
              : "It is downloaded and ready to start."}
          </p>
        </div>
        <Button
          disabled={actionLocked}
          onclick={() => {
            if (startPlan) void setup.run(startPlan);
          }}
          ><PlayIcon />{startPlan.downloads.length
            ? "Download and start"
            : "Start"}</Button
        >
      </section>
    {:else if running && instance}
      <RuntimeUses
        {session}
        {entry}
        instanceID={instance.id}
        disabled={actionLocked}
        {onOpenTask}
      />
    {/if}
    <!-- Whatever is missing comes first; one next step at a time. -->
    {#if updatePlan && !firstSetup && !startPlan?.downloads.length}
      <section class="runtime-card" aria-label="Update">
        <div class="min-w-0 flex-1">
          <p class="content-section-title">
            {updatePlan.updateEngine
              ? `${entry.name} ${entry.version} is available`
              : `Newer ${updatePlan.downloads.map((model) => model.name).join(" and ")} available`}
          </p>
          <p class="content-meta mt-0.5">
            {planSize(updatePlan)} to download{updatePlan.updateEngine &&
            updatePlan.downloads.length
              ? `, including ${updatePlan.downloads.map((model) => model.name).join(" and ")}`
              : ""}.
            {running
              ? "It stops while updating, then starts again."
              : "What you have keeps working until then."}
          </p>
        </div>
        <Button
          variant="outline"
          disabled={actionLocked}
          onclick={() => {
            if (updatePlan) void setup.run(updatePlan);
          }}><DownloadIcon />Update</Button
        >
      </section>
    {/if}
    {#if firstSetup}
      <!-- The card above already offers the models most people want. -->
      {#if !settingUp}<Disclosure title="All models"
          >{@render catalog()}</Disclosure
        >{/if}
    {:else}{@render catalog()}{/if}
    {#snippet catalog()}<RuntimeModelCatalog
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
      {chosen}
      inUse={modelsInUse(entry, instance, usedTasks)}
      onUse={useModel}
      onTurnOff={(model) => {
        const next = runtimeModelRemoval(instance, model.id);
        if (next && installed && !running)
          act(() => runtime.saveInstance(next));
      }}
      onRemove={(model) => {
        if (instance && installed && !running && !actionLocked)
          confirming = { kind: "model", model };
      }}
      onCancel={() => {
        if (instance) void runtime.cancel(instance.id);
      }}
    />{/snippet}
    <section
      class="runtime-settings"
      aria-labelledby={`${uid}-settings-heading`}
    >
      <h3 id={`${uid}-settings-heading`} class="content-kicker mb-2">
        Settings
      </h3>
      <div class="runtime-settings-list">
        {#if instance}
          <DisclosureButton
            title="Preferences"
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
                {#if instance.diarizationModel}<p class="content-meta">
                    Start, Stop and Restart affect all selected models together.
                    Choose speaker labels separately for each audio file.
                  </p>{:else if instance.speechModel}<p class="content-meta">
                    Start, Stop and Restart affect transcription and speech
                    together.
                  </p>{:else if instance.cleanupModel}<p class="content-meta">
                    Start, Stop and Restart affect transcription and cleanup
                    together.
                  </p>{/if}
                {#if switchable && installed}<fieldset
                    disabled={actionLocked || running}
                  >
                    <legend class="content-section-title mb-2"
                      >Runs on</legend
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
                  Workflows that use it keep it selected.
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
            summary="official release · verified"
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
            title="Remove"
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
                  >Delete entry</Button
                >
              </div>{/if}
          </div>
        {/if}
      </div>
    </section>
  </div>
  {#if !layout}
    <div
      class={["flex shrink-0 flex-col border-t border-hairline", { "h-56": !panelCollapsed }]}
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
    ? "Deletes this downloaded model. Workflows that use it stop working until you download it again or choose another model."
    : confirming?.kind === "files"
      ? "Deletes this engine and its downloaded models. Workflows that use it stop working until you set it up again. Other engines are untouched."
      : "Removes this entry only. Downloaded files stay on disk."}
  error={removalError}
  ondismiss={dismissRemoval}
>
  {#if confirming?.kind === "instance"}
    {#if deletionReferences.workflows.length}
      <p class="text-sm">
        Choose something else in these workflows before deleting:
        {deletionReferences.workflows.join(", ")}.
      </p>
    {/if}
    {#if deletionReferences.connections.length}
      <p class="text-sm">
        In Servers, delete or change these entries first: {deletionReferences.connections.join(", ")}.
      </p>
    {/if}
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
            ? "Remove engine and models"
            : "Delete entry"}
    </Button>
  {/snippet}
</ActionDialog>

<style>
  .runtime-next {
    margin-block: 16px 8px;
  }
  .runtime-card {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
    margin-block: 16px 8px;
    padding: 16px;
    border: 1px solid var(--hairline);
    border-radius: var(--radius-lg);
    background: var(--card);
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
    margin-top: 8px;
    padding-block: 16px 24px;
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
