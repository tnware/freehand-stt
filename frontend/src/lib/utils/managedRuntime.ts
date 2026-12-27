import type { Instance, Model, Status } from "$bindings/managedruntime";
import { Role } from "$bindings/compatibility";

export function isSpeechRuntimeModel(model: Model): boolean {
  return !!model.contracts?.some((contract) => contract.role === Role.Speech);
}

export function isDiarizationRuntimeModel(model: Model): boolean {
  return !!model.contracts?.some(
    (contract) => contract.role === Role.Diarization,
  );
}

export function supportsSpeakerLabels(model: Model | undefined): boolean {
  return !!model?.contracts?.some(
    (contract) =>
      contract.role === Role.Transcription &&
      contract.behavior.capabilities.fileDiarization,
  );
}

export function isCleanupRuntimeModel(model: Model | undefined): boolean {
  return !!model?.contracts?.some(
    (contract) => contract.role === Role.PostProcessing,
  );
}

type SelectedModels = Pick<
  Instance,
  "model" | "speechModel" | "cleanupModel" | "diarizationModel"
>;

/** Every model one local engine loads together. */
export function selectedRuntimeModels(
  selection: SelectedModels | undefined,
): string[] {
  return [
    selection?.model,
    selection?.speechModel,
    selection?.cleanupModel,
    selection?.diarizationModel,
  ].filter((id): id is string => !!id);
}

/** Which of them does this task. */
export function runtimeModelFor(
  selection: SelectedModels | undefined,
  role: Role,
): string {
  if (role === Role.Speech) return selection?.speechModel ?? "";
  if (role === Role.Diarization) return selection?.diarizationModel ?? "";
  return (
    (role === Role.PostProcessing && selection?.cleanupModel) ||
    selection?.model ||
    ""
  );
}

/** Adds a model beside the others it can run with, and replaces its own kind. */
export function runtimeModelSelection(
  instance: Instance,
  model: Model,
  models: readonly Model[] = [],
): Instance {
  if (selectedRuntimeModels(instance).includes(model.id)) return instance;
  if (isSpeechRuntimeModel(model))
    return { ...instance, speechModel: model.id };
  if (isDiarizationRuntimeModel(model))
    return { ...instance, diarizationModel: model.id };
  const cleanupOnly = isCleanupRuntimeModel(
    models.find((entry) => entry.id === instance.model),
  );
  if (isCleanupRuntimeModel(model))
    return instance.model && !cleanupOnly
      ? { ...instance, cleanupModel: model.id }
      : { ...instance, model: model.id, cleanupModel: "" };
  return {
    ...instance,
    model: model.id,
    ...(cleanupOnly ? { cleanupModel: instance.model } : {}),
  };
}

/** The selection without this model, or nothing when it cannot be left out. */
export function runtimeModelRemoval(
  instance: Instance | undefined,
  id: string,
): Instance | null {
  if (!instance || !id) return null;
  if (instance.speechModel === id) return { ...instance, speechModel: "" };
  if (instance.diarizationModel === id)
    return { ...instance, diarizationModel: "" };
  if (instance.cleanupModel === id) return { ...instance, cleanupModel: "" };
  return instance.model === id && instance.cleanupModel
    ? { ...instance, model: instance.cleanupModel, cleanupModel: "" }
    : null;
}

export function runtimeModelsDownloaded(
  instance: Instance,
  models: readonly Model[],
): boolean {
  return (
    !!instance.model &&
    selectedRuntimeModels(instance).every((id) =>
      models.some((model) => model.id === id && model.installed),
    )
  );
}

export function backendLabel(backend: string): string {
  if (backend === "cpu") return "CPU";
  if (backend === "cuda") return "NVIDIA GPU (CUDA)";
  if (backend === "vulkan") return "GPU (Vulkan)";
  if (backend === "metal") return "Apple GPU (Metal)";
  return backend.toUpperCase();
}

export function runtimePresentation(
  status: Status | null | undefined,
  now = Date.now(),
  pending = "",
) {
  // Binding admission is asynchronous. Describe that request until the backend
  // publishes its own stage; never turn a pending action into optimistic state.
  const pendingLabels: Record<string, string> = {
    Start: "Starting",
    Stop: "Stopping",
    Restart: "Restarting",
    Cancelling: "Cancelling operation",
    Install: "Installing",
    Remove: "Removing files",
    RefreshCatalog: "Refreshing catalog",
    "Switch runtime binary": "Switching version",
    "Download model": "Preparing download",
    "Remove model": "Removing model",
    "Save instance": "Saving settings",
    "Delete instance": "Deleting entry",
  };
  const pendingActivity = pending ? (pendingLabels[pending] ?? "Working") : "";
  const cancelling = pending === "Cancelling";
  const starting = status?.state === "starting";
  const stages: Record<string, string> = {
    verifying_runtime: "Checking files",
    verifying_model: "Checking the model",
    launching: "Launching",
    waiting_ready: "Waiting until it is ready",
    warming_up: "Warming up the model",
    loading_warming: "Loading and warming up the model",
  };
  const stage = starting
    ? (stages[status.startupProgress?.phase ?? ""] ?? "Starting")
    : "";
  const since = status?.startupProgress?.startedAt;
  const startup =
    starting && !cancelling
      ? `${stage}${since && Number.isFinite(since) ? ` · ${Math.max(0, Math.floor((now - since) / 1000))}s in this stage` : ""}`
      : "";
  const supported = status?.supported === true;
  const labels: Record<string, string> = {
    not_installed: "Not installed",
    installing: "Installing",
    installed: "Installed",
    starting: "Starting",
    running: "Running",
    stopping: "Stopping",
    stopped: "Stopped",
    error: "Needs attention",
  };
  const installed =
    !!status &&
    !["not_installed", "installing"].includes(status.state) &&
    !!(
      status.backend ||
      ["installed", "starting", "running", "stopping", "stopped"].includes(
        status.state,
      )
    );
  const ready = supported && status.state === "running";
  const selected = status?.models?.find(
    (model) => model.id === status.selectedModel,
  );
  const operation = status?.operation;
  const acquisition = status?.acquisition;
  const active = operation?.outcome === "running";
  const phaseLabels: Record<string, string> = {
    preparing: "Preparing download",
    downloading: "Downloading model",
    verifying: "Verifying model",
  };
  const operationLabels: Record<string, string> = {
    install: "Installing",
    download: "Downloading model",
    start: "Starting",
    startup:
      starting || status?.state === "running"
        ? "Starting"
        : "Checking files",
    restart: "Restarting",
    stop: "Stopping",
    catalog: "Refreshing catalog",
    remove: "Removing files",
    remove_model: "Removing model",
  };
  const backendActivity =
    stage ||
    (status?.state === "stopping"
      ? "Stopping"
      : active && operation.kind === "download"
        ? (phaseLabels[acquisition?.phase ?? ""] ?? "Preparing download")
        : (operationLabels[status?.phase || operation?.kind || ""] ??
          "Working"));
  const activity = cancelling
    ? pendingActivity
    : active || starting || status?.state === "stopping"
      ? backendActivity
      : pendingActivity || backendActivity;
  const completionLabels: Record<string, string> = {
    install: "Installed.",
    download: "Model downloaded and verified.",
    start: "Ready.",
    startup: status?.state === "running" ? "Ready." : "",
    restart: "Restarted.",
    stop: "Stopped.",
    remove: "Files removed.",
    remove_model: "Model removed.",
  };
  const completion =
    !operation?.id || active || pendingActivity
      ? ""
      : operation.outcome === "succeeded"
        ? (completionLabels[operation.kind] ?? "")
        : operation.outcome === "cancelled"
          ? "Operation cancelled."
          : operation.outcome === "failed"
            ? operation.error || "Operation failed. Review the error and retry."
            : "";
  const modelName = status?.models?.find(
    (model) => model.id === operation?.model,
  )?.name;
  const measured =
    active &&
    !cancelling &&
    operation.kind === "download" &&
    acquisition?.phase === "downloading";
  const bytes = acquisition?.bytes ?? 0;
  const total = acquisition?.totalBytes ?? 0;
  const busy =
    !!pendingActivity ||
    !!active ||
    starting ||
    status?.state === "stopping" ||
    status?.state === "installing";
  const error =
    pendingActivity || active
      ? ""
      : status?.error ||
        (operation?.outcome === "failed"
          ? operation.error || "Operation failed. Review the error and retry."
          : "");
  // Presentation only: process activity never substitutes for task admission.
  const tone: "neutral" | "accent" | "success" | "warning" | "danger" =
    status?.supported === false
      ? "warning"
      : busy
        ? "accent"
        : error || status?.state === "error"
          ? "danger"
          : ready
            ? "success"
            : "neutral";
  return {
    busy,
    tone,
    backend: backendLabel(status?.backend ?? ""),
    activity,
    startup,
    completion,
    error,
    operationModel: pendingActivity && !active ? "" : (modelName ?? ""),
    transferred: measured
      ? `${transferSize(bytes)}${total > 0 ? ` / ${transferSize(total)}` : " downloaded"}`
      : "",
    label: !status
      ? "Status unavailable"
      : !supported
        ? "Unavailable on this platform"
        : active || pendingActivity
          ? activity
          : (labels[status.state] ?? "Checking status"),
    installed,
    ready,
    selected,
    step: ready
      ? 3
      : selected?.installed || status?.state === "starting"
        ? 2
        : installed
          ? 1
          : 0,
    percent:
      starting || cancelling || (pendingActivity && !active)
        ? null
        : active && operation.kind === "download"
          ? measured && total > 0
            ? Math.floor(Math.min(1, bytes / total) * 100)
            : null
          : status && Number.isFinite(status.progress) && status.progress >= 0
            ? Math.round(Math.min(1, status.progress) * 100)
            : null,
  };
}
function transferSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  return bytes >= 1_000_000_000
    ? `${(bytes / 1_000_000_000).toFixed(2)} GB`
    : `${(bytes / 1_000_000).toFixed(1)} MB`;
}
export function modelSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "Size not reported";
  return bytes >= 1_000_000_000
    ? `${(bytes / 1_000_000_000).toFixed(1)} GB`
    : `${Math.ceil(bytes / 1_000_000)} MB`;
}
export function catalogGroups(models: Model[]) {
  const sorted = [...models].sort(
    (a, b) =>
      Number(b.recommended) - Number(a.recommended) ||
      a.name.localeCompare(b.name),
  );
  return [
    { label: "Downloaded", models: sorted.filter((m) => m.installed) },
    {
      label: "Available to download",
      models: sorted.filter((m) => !m.installed),
    },
  ];
}
