import type { Instance, Model, Status } from "$bindings/managedruntime";
import { runtimeModelsDownloaded } from "./managedRuntime";

/** Saved selections identify models; only live runtime inventory proves downloads. */
export function runtimeConnectionModels(
  instance?: Instance,
  status?: Status,
  catalog: readonly Model[] = [],
) {
  const selectedModel = (id: string | undefined) => {
    if (!id) return null;
    const model = status?.models?.find((candidate) => candidate.id === id);
    const downloading =
      status?.operation?.kind === "download" &&
      status.operation.outcome === "running" &&
      status.operation.model === id;
    return {
      id,
      name:
        model?.name ||
        catalog.find((candidate) => candidate.id === id)?.name ||
        id,
      downloaded: model?.installed === true,
      missing: !!model && !model.installed,
      downloading,
      unavailable: !!status && !model,
      label: !status
        ? "Download status unavailable"
        : downloading
          ? "Downloading"
          : !model
            ? "No longer offered"
            : model.installed
              ? "Downloaded"
              : "Not downloaded",
    };
  };
  const primary = selectedModel(instance?.model);
  const speech = selectedModel(instance?.speechModel);
  const cleanup = selectedModel(instance?.cleanupModel);
  const diarization = selectedModel(instance?.diarizationModel);
  const companions = [
    { name: "Speech model", model: speech },
    { name: "Cleanup model", model: cleanup },
    { name: "Speaker model", model: diarization },
  ].flatMap(({ name, model }) => (model ? [{ name, model }] : []));
  const downloaded =
    !!instance &&
    !!status &&
    runtimeModelsDownloaded(instance, status.models ?? []);
  const summary = () => {
    if (!primary) return "No model selected";
    if (!status) return "Model status unavailable";
    if (primary.unavailable) return "Selected model unavailable";
    const unavailable = companions.find((entry) => entry.model.unavailable);
    if (unavailable) return `${unavailable.name} unavailable`;
    if (primary.downloading) return "Downloading selected model";
    const downloading = companions.find((entry) => entry.model.downloading);
    if (downloading) return `Downloading ${downloading.name.toLowerCase()}`;
    if (downloaded)
      return companions.length ? "Models downloaded" : "Model downloaded";
    const missing = companions.filter((entry) => entry.model.missing);
    if (primary.missing)
      return missing.length ? "Models not downloaded" : "Model not downloaded";
    return missing.length > 1
      ? "Models not downloaded"
      : `${missing[0]?.name ?? "Model"} not downloaded`;
  };
  return {
    primary,
    speech,
    cleanup,
    diarization,
    downloaded,
    summary: summary(),
  };
}
