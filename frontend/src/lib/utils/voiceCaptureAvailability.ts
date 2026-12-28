import type { Status } from "$bindings/managedruntime";
import {
  connectionCancelled,
  connectionStatusLabel,
  connectionSucceeded,
  type TaskConnectionDetails,
} from "$lib/utils/connection";
import { runtimePresentation } from "$lib/utils/managedRuntime";

export interface VoiceCaptureAvailability {
  label: string;
  detail: string;
  blocked: boolean;
  busy: boolean;
  attention: boolean;
  action: "check" | "runtime" | "start" | "";
}

export const MICROPHONE_UNAVAILABLE: VoiceCaptureAvailability = {
  label: "Microphone not found",
  detail: "Connect the microphone you chose, or choose another one.",
  blocked: true,
  busy: false,
  attention: true,
  action: "",
};

/** Metadata failures describe availability; they cannot prove inference is unusable. */
export function manualVoiceAvailability(
  connection: TaskConnectionDetails,
  checked: boolean,
): VoiceCaptureAvailability {
  // Recording would be refused, whatever the server's own state.
  if (connection.missing)
    return {
      label:
        connection.missing === "model"
          ? "Choose a model first"
          : "Choose a server first",
      detail:
        connection.missing === "model"
          ? `Dictation needs a model on ${connection.selected?.name || "this server"}.`
          : "Dictation needs a server or a local model.",
      blocked: true,
      busy: false,
      attention: true,
      action: "",
    };
  const checking =
    connection.loading ||
    connection.busy ||
    (!!connection.selected && !checked);
  if (checking)
    return {
      label: "Checking connection",
      detail: "Checking server availability…",
      blocked: true,
      busy: true,
      attention: false,
      action: "",
    };
  if (
    connection.stale ||
    !connection.result ||
    connectionCancelled(connection.result)
  )
    return {
      label: "Connection availability unknown",
      detail: connection.stale
        ? "The saved Voice connection changed. Check again or try recording."
        : "Could not confirm server availability. Check again or try recording.",
      blocked: false,
      busy: false,
      attention: true,
      action: connection.selected ? "check" : "",
    };
  if (!connectionSucceeded(connection.result) || !connection.result.reachable)
    return {
      label: "Connection check failed",
      detail: `${connectionSucceeded(connection.result) ? "Could not confirm server availability" : connectionStatusLabel(connection.result)}. Check again or try recording.`,
      blocked: false,
      busy: false,
      attention: true,
      action: connection.selected ? "check" : "",
    };
  return {
    label: "",
    detail: "Server reachable",
    blocked: false,
    busy: false,
    attention: false,
    action: "",
  };
}

/** Everything is downloaded, so starting is all that is left. */
function startable(status: Status): boolean {
  return (
    ["installed", "stopped"].includes(status.state) &&
    [
      status.selectedModel,
      status.selectedSpeechModel,
      status.selectedCleanupModel,
      status.selectedDiarizationModel,
    ]
      .filter(Boolean)
      .every((id) =>
        status.models?.some((model) => model.id === id && model.installed),
      )
  );
}

/** Only the selected runtime's authoritative running state admits a new recording. */
export function managedVoiceAvailability(
  status: Status | null | undefined,
  now: number,
  { pending = "", busy = false, checking = false, error = "" } = {},
): VoiceCaptureAvailability {
  if (!status)
    return {
      label:
        error || !checking
          ? "Could not check the local model"
          : "Checking the local model",
      detail:
        error ||
        (checking
          ? "Reading its status."
          : "Open Local models to review it."),
      blocked: true,
      busy: checking && !error,
      attention: !checking || !!error,
      action: checking && !error ? "" : "runtime",
    };
  const view = runtimePresentation(status, now, pending);
  const working =
    busy ||
    !!pending ||
    status.operation?.outcome === "running" ||
    ["installing", "starting", "stopping"].includes(status.state);
  const problem = working ? "" : error || view.error;
  const ready = view.ready && !working;
  return {
    label: working
      ? pending === "Start" ||
        (status.state === "starting" && pending !== "Cancelling")
        ? "Starting the local model"
        : view.activity
      : problem
        ? "The local model needs attention"
        : ready
          ? ""
          : status.state === "stopped" || status.state === "installed"
            ? "The local model is not running"
            : view.label,
    detail: view.startup || problem || (ready ? "The local model is running" : ""),
    blocked: !ready,
    busy: working,
    attention: !!problem || (!working && !ready),
    action: ready || working ? "" : startable(status) ? "start" : "runtime",
  };
}
