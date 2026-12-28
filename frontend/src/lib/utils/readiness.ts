import type { InstanceStatus } from "$bindings/managedruntime";
import { runtimePresentation } from "$lib/utils/managedRuntime";
import { platformPresentation } from "$lib/platform";
import type { SettingsSectionID } from "$lib/navigation";
import {
  AuthenticationMode,
  type ConnectionResult,
  type Device,
  type Settings,
} from "$lib/state";
import {
  connectionDescription,
  connectionSucceeded,
} from "$lib/utils/connection";
import { endpointLabel } from "$lib/utils/endpoint";
import {
  microphoneLabel,
  microphoneMissing,
  SYSTEM_DEFAULT_MICROPHONE,
} from "$lib/utils/microphone";

export type ReadinessStepStatus = "complete" | "pending" | "attention";

export type ReadinessStep = {
  id: "server" | "credential" | "microphone" | "shortcut" | "connection";
  label: string;
  detail: string;
  /** Compact identity, without repeating the next-step instruction. */
  summary?: string;
  status: ReadinessStepStatus;
  blocking: boolean;
  settingsSection?: SettingsSectionID;
};

export type Readiness = {
  /** A saved choice remains selected while its model/authentication needs work. */
  connectionSelected?: boolean;
  managedInstanceID?: string;
  initialSetup: boolean;
  recoveryNeeded: boolean;
  recoveryKey: string;
  show: boolean;
  canComplete: boolean;
  canTestConnection: boolean;
  completedCount: number;
  steps: ReadinessStep[];
};

const compactModel = (model: string): string =>
  model.split("/").at(-1) ?? model;

export function appReadiness(
  settings: Settings,
  connection: ConnectionResult | null,
  devices: Device[],
  devicesLoading: boolean,
  task: "voice" | "file" = "voice",
  instance?: InstanceStatus | null,
): Readiness {
  const native = platformPresentation(settings.platform);
  const voice = task === "voice";
  const endpoint = voice ? settings.voiceTranscription : settings;
  const managed = !!endpoint.managedInstanceID;
  const selectedConnectionID =
    settings.savedConnections.selected?.[voice ? "voice" : "stt"];
  const selectedConnection = settings.savedConnections.entries?.find(
    (entry) => entry.id === selectedConnectionID,
  );
  const connectionSelected = managed || !!selectedConnectionID;
  const runtime =
    instance && instance.instance.id === endpoint.managedInstanceID
      ? instance.status
      : undefined;
  const hasCredential = voice
    ? !!settings.savedConnections.entries?.find(
        (c) => c.id === settings.savedConnections.selected?.voice,
      )?.hasCredential
    : settings.credentialConfigured;
  const initialSetup = voice && !settings.setupCompleted;
  const serverLoadedModel =
    !(voice && settings.voiceTranscription.realtime) &&
    !!settings.compatibilityProfiles.transcription?.find(
      (p) => p.id === endpoint.compatibilityProfile,
    )?.capabilities.serverLoadedModel;
  const serverConfigured = Boolean(
    endpoint.baseURL.trim() && (serverLoadedModel || endpoint.model.trim()),
  );
  // A picked name still says more than how the server loads it.
  const modelLabel =
    serverLoadedModel && !endpoint.model.trim()
      ? "The server’s own model"
      : compactModel(endpoint.model);
  const credentialConfigured =
    endpoint.authenticationMode === AuthenticationMode.AuthenticationModeNone ||
    hasCredential;
  const microphoneChoice = settings.microphoneID || SYSTEM_DEFAULT_MICROPHONE;
  const selectedMicrophoneMissing = microphoneMissing(
    microphoneChoice,
    devices,
  );
  const microphoneConfigured = devices.length > 0 && !selectedMicrophoneMissing;
  const shortcutConfigured = Boolean(settings.toggleShortcut.trim());
  const connectionVerified =
    connection !== null && connectionSucceeded(connection);

  const allSteps: ReadinessStep[] = [
    {
      id: "server",
      label: "Server",
      summary: serverConfigured
        ? `${endpointLabel(endpoint.baseURL)} · ${modelLabel}`
        : selectedConnection?.name,
      detail: serverConfigured
        ? `${endpointLabel(endpoint.baseURL)} · ${modelLabel}`
        : selectedConnection
          ? `${selectedConnection.name} · ${endpoint.baseURL.trim() ? "Choose a model to continue." : "Check this server’s address."}`
          : serverLoadedModel
            ? "Add a server."
            : "Add a server and a model.",
      status: serverConfigured ? "complete" : "attention",
      blocking: !serverConfigured,
      settingsSection: voice ? "voice-transcription" : "server",
    },
    {
      id: "credential",
      label: "API key",
      detail:
        endpoint.authenticationMode ===
        AuthenticationMode.AuthenticationModeNone
          ? "This server does not need one."
          : hasCredential
            ? `Stored in ${native.credentialStore}.`
            : "This server needs an API key.",
      status: credentialConfigured ? "complete" : "attention",
      blocking: !credentialConfigured,
      settingsSection: voice ? "voice-transcription" : "server",
    },
    {
      id: "microphone",
      label: "Microphone",
      detail: devicesLoading
        ? `Looking for ${native.name} audio input devices…`
        : devices.length === 0
          ? "No usable microphone was found."
          : selectedMicrophoneMissing
            ? "The selected microphone is not currently available."
            : microphoneLabel(microphoneChoice, devices),
      status: devicesLoading
        ? "pending"
        : microphoneConfigured
          ? "complete"
          : "attention",
      blocking: initialSetup
        ? !microphoneConfigured
        : !devicesLoading && !microphoneConfigured,
      settingsSection: "audio",
    },
    {
      id: "shortcut",
      label: "Recording shortcut",
      detail: shortcutConfigured
        ? settings.toggleShortcut
        : "Not assigned. Use Start recording in Freehand, or record a shortcut in Settings.",
      status: "complete",
      blocking: false,
      settingsSection: "shortcuts",
    },
    {
      id: "connection",
      label: "Server check",
      detail: connectionVerified
        ? "The server answered."
        : connection
          ? connectionDescription(connection, settings.platform, hasCredential)
          : "Not checked yet.",
      status: connectionVerified
        ? "complete"
        : connection
          ? "attention"
          : "pending",
      blocking: connection ? !connectionVerified : initialSetup,
      settingsSection: voice ? "voice-transcription" : "server",
    },
  ];

  if (managed) {
    const view = runtimePresentation(runtime);
    const modelName =
      view.selected?.name ?? runtime?.selectedModel ?? "Local model";
    const missingCompanion = [
      { id: runtime?.selectedSpeechModel, name: "speech" },
      { id: runtime?.selectedCleanupModel, name: "cleanup" },
      { id: runtime?.selectedDiarizationModel, name: "speaker" },
    ].find(
      ({ id }) =>
        id &&
        !runtime?.models?.some((model) => model.id === id && model.installed),
    );
    const setupDetail = !runtime
      ? "This model could not be found. Choose another."
      : !runtime.supported
        ? "It cannot run on this computer. Choose another model or a server."
        : view.busy
          ? view.activity
          : view.error || runtime.state === "error"
            ? "Review the error before continuing."
            : !view.installed
              ? "Set it up to continue."
              : !view.selected?.installed
                ? "Download the selected model to continue."
                : missingCompanion
                  ? `Download the selected ${missingCompanion.name} model before starting.`
                  : "Start it to continue.";
    allSteps[0] = {
      id: "server",
      label: "Local model",
      summary: modelName,
      detail: view.ready ? modelName : `${modelName} · ${setupDetail}`,
      status: view.ready ? "complete" : "attention",
      blocking: !view.ready,
      settingsSection: "local-runtime",
    };
    allSteps[1] = {
      id: "credential",
      label: "Local transcription",
      detail:
        "Nothing leaves this computer, and Freehand never switches to a server on its own.",
      status: "complete",
      blocking: false,
    };
    allSteps[4] = {
      id: "connection",
      label: "Local model",
      detail: runtime?.error || (view.busy ? view.activity : view.label),
      status: view.ready ? "complete" : "attention",
      blocking: !view.ready,
      settingsSection: "local-runtime",
    };
  }

  const steps =
    task === "file"
      ? allSteps.filter(
          (step) => step.id !== "microphone" && step.id !== "shortcut",
        )
      : allSteps;
  const blockers = steps.filter(
    (step) => step.blocking && step.status !== "complete",
  );
  const recoveryNeeded = steps.some(
    (step) => step.status === "attention" && step.blocking,
  );
  const recoveryKey = JSON.stringify({
    managed: managed
      ? {
          instanceID: endpoint.managedInstanceID,
          state: runtime?.state,
          supported: runtime?.supported,
          model: runtime?.selectedModel,
        }
      : null,
    attention: steps
      .filter((step) => step.status === "attention" && step.blocking)
      .map((step) => step.id),
    server: endpoint.baseURL,
    model: serverLoadedModel ? "" : endpoint.model,
    profile: endpoint.compatibilityProfile,
    authentication: endpoint.authenticationMode,
    credentialConfigured: hasCredential,
    microphone: microphoneChoice,
    connection: connection
      ? {
          reachable: connection.reachable,
          probe: connection.probe,
          httpStatus: connection.httpStatus,
          errorKind: connection.errorKind,
        }
      : null,
  });

  return {
    connectionSelected,
    managedInstanceID: endpoint.managedInstanceID,
    initialSetup,
    recoveryNeeded,
    recoveryKey,
    show: initialSetup || recoveryNeeded,
    canComplete: initialSetup && blockers.length === 0,
    canTestConnection: !managed && serverConfigured && credentialConfigured,
    completedCount: steps.filter((step) => step.status === "complete").length,
    steps,
  };
}

/** First-run setup cannot be bypassed; an established user's repeated recovery state can. */
export const readinessVisible = (
  readiness: Readiness,
  dismissedRecoveryKey: string,
): boolean =>
  readiness.initialSetup ||
  (readiness.recoveryNeeded && readiness.recoveryKey !== dismissedRecoveryKey);
