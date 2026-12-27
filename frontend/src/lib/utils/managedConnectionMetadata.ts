import { Purpose } from "$bindings/savedconnection";
import type { InstanceStatus } from "$bindings/managedruntime";
import { runtimePresentation } from "./managedRuntime";
import type { Settings } from "$lib/state";

export interface RuntimeMetadataSource {
  statusFor: (id: string) => InstanceStatus | undefined;
  pendingFor: (id: string) => string;
}

/** Metadata follows the selected process lifecycle, independently of drafts. */
export function managedConnectionMetadata(
  settings: Settings | null,
  purpose: Purpose,
  runtime?: RuntimeMetadataSource,
) {
  if (!settings || !runtime) return null;
  const feature =
    purpose === Purpose.Voice
      ? settings.voiceTranscription
      : purpose === Purpose.Transcription
        ? settings
        : purpose === Purpose.Cleanup
          ? settings.postProcessing
          : settings.textToSpeech;
  const id = feature.managedInstanceID;
  if (!id) return null;
  const row = runtime.statusFor(id);
  const pending = runtime.pendingFor(id);
  const state = row?.status.state ?? "loading";
  const starting =
    state === "starting" || pending === "Start" || pending === "Restart";
  const stopping =
    state === "stopping" || pending === "Stop" || pending === "Cancelling";
  const ready =
    row?.status.supported === true &&
    state === "running" &&
    !starting &&
    !stopping;
  const presentation = runtimePresentation(row?.status, undefined, pending);
  return {
    presentation,
    ready,
    key: JSON.stringify([
      id,
      state,
      row?.instance.model,
      row?.instance.speechModel,
      row?.instance.cleanupModel,
      row?.instance.diarizationModel,
      row?.status.operation?.id,
      starting,
      stopping,
    ]),
    label: starting
      ? "Starting the local model"
      : stopping
        ? "Stopping the local model"
        : state === "loading"
          ? "Checking the local model"
          : "The local model is not running",
    detail: starting
      ? "The model is loading."
      : stopping
        ? "It can be started again once it has stopped."
        : state === "loading"
          ? "Reading its status."
          : "Start it to use it here.",
  };
}
