import {
  ConnectionErrorKind,
  ConnectionProbe,
  ModelPresence,
  type ConnectionResult,
  type Settings,
} from "$lib/state";

import { explainFailure, isServerFailure } from "$lib/utils/failure";
import { platformPresentation } from "$lib/platform";
import { endpointHost } from "$lib/utils/endpoint";
import { Purpose } from "$bindings/savedconnection";
import type { SettingsEditor } from "$lib/stores/editor.svelte";

export interface TaskConnectionStatus {
  scope: string;
  label: string;
  detail: string;
  title: string;
  dot: string;
  /** The last real request failed, whatever the metadata check says. */
  failed?: boolean;
}

/**
 * A metadata check cannot prove that requests work. When the task's own last
 * request failed because of the server, that is what the footer reports until
 * another request succeeds.
 */
export function withRequestFailure(
  status: TaskConnectionStatus,
  details: Pick<TaskConnectionDetails, "busy" | "runtime">,
  message: string | null,
): TaskConnectionStatus {
  if (message === null || details.busy || details.runtime?.ready === false)
    return status;
  const failure = explainFailure(message);
  if (!isServerFailure(failure)) return status;
  return {
    ...status,
    label: "Last request failed",
    detail: "",
    title: `${status.scope}: ${failure.text}`,
    dot: "bg-destructive",
    failed: true,
  };
}

type TaskConnectionSource = Pick<
  SettingsEditor,
  | "applied"
  | "currentVoiceConnection"
  | "voiceConnectionTesting"
  | "connection"
  | "ttsConnection"
  | "sttConnectionStale"
  | "ttsConnectionStale"
  | "sttConnectionTesting"
  | "ttsConnectionTesting"
  | "connectionResultStale"
> &
  Partial<Pick<SettingsEditor, "managedMetadata">>;

export function taskConnectionDetails(
  mode: string,
  source: TaskConnectionSource,
) {
  const speech = mode === "tts";
  const voice = mode === "voice";
  const purpose = speech
    ? Purpose.Speech
    : voice
      ? Purpose.Voice
      : Purpose.Transcription;
  const settings = source.applied;
  const endpoint = speech
    ? settings?.textToSpeech
    : voice
      ? settings?.voiceTranscription
      : settings;
  const selected = settings?.savedConnections.entries?.find(
    (c) => c.id === settings.savedConnections.selected?.[purpose],
  );
  const profiles = speech
    ? settings?.compatibilityProfiles?.speech
    : settings?.compatibilityProfiles?.transcription;
  const modelOnServer =
    !(voice && settings?.voiceTranscription.realtime) &&
    !!profiles?.find((p) => p.id === endpoint?.compatibilityProfile)
      ?.capabilities?.serverLoadedModel;
  return {
    purpose,
    /** What still has to be chosen before this task can run at all. */
    missing: !settings
      ? ("" as const)
      : !selected && !endpoint?.managedInstanceID
        ? ("server" as const)
        : !endpoint?.managedInstanceID && !endpoint?.model && !modelOnServer
          ? ("model" as const)
          : ("" as const),
    runtime: source.managedMetadata?.(purpose) ?? null,
    platform: settings?.platform ?? "windows",
    task: speech
      ? "Text to speech"
      : voice
        ? "Voice transcription"
        : "Audio-file transcription",
    loading: !settings,
    enabled: !speech || !!settings?.textToSpeech.enabled,
    selected,
    host: endpoint ? endpointHost(endpoint.baseURL) : "",
    model: endpoint?.model ?? "",
    result: speech
      ? source.ttsConnection
      : voice
        ? source.currentVoiceConnection
        : source.connection,
    busy: speech
      ? source.ttsConnectionTesting
      : voice
        ? source.voiceConnectionTesting
        : source.sttConnectionTesting,
    stale:
      !!settings &&
      ((speech
        ? source.ttsConnectionStale
        : voice
          ? false
          : source.sttConnectionStale) ||
        source.connectionResultStale(purpose, settings)),
  };
}

export type TaskConnectionDetails = ReturnType<typeof taskConnectionDetails>;

export function taskConnectionStatus(
  mode: string,
  source: TaskConnectionSource,
  now: number,
): TaskConnectionStatus {
  const detail = taskConnectionDetails(mode, source);
  const scope = mode === "tts" ? "Text to speech" : "Transcription";
  const connection = detail.result;
  const host = detail.host;
  const summary = (
    label: string,
    detail: string,
    dot = "bg-muted-foreground",
    title = detail,
  ): TaskConnectionStatus => ({
    scope,
    label,
    detail,
    dot,
    title: `${scope}: ${title}`,
  });
  if (detail.loading) return summary("Loading", "reading settings");
  if (!detail.enabled) return summary("Off", "generation disabled");
  if (detail.runtime && !detail.runtime.ready) {
    const tone = detail.runtime.presentation.tone;
    return summary(
      detail.runtime.label,
      detail.runtime.detail,
      tone === "danger"
        ? "bg-destructive"
        : tone === "accent"
          ? "bg-primary"
          : "bg-warning",
    );
  }
  // A draft check must never be attributed to the applied task.
  if (detail.busy) return summary("Checking", "metadata only");
  if (detail.stale)
    return summary(
      "Settings changed",
      [host, "check again"].filter(Boolean).join(" · "),
      "bg-warning",
    );
  if (!connection) return summary("Not checked", host);
  if (connectionCancelled(connection))
    return summary(
      connectionStatusLabel(connection),
      host,
      "bg-muted-foreground",
      connectionDescription(connection),
    );
  const elapsed = Math.max(0, now - Date.parse(connection.checkedAt));
  const minutes = Math.floor(elapsed / 60_000);
  const hours = Math.floor(minutes / 60);
  const age =
    minutes < 1
      ? "checked just now"
      : minutes < 60
        ? `checked ${minutes}m ago`
        : hours < 24
          ? `checked ${hours}h ago`
          : `checked ${Math.floor(hours / 24)}d ago`;
  return summary(
    connectionSucceeded(connection) ? "Reachable" : "Unavailable",
    [host, age].filter(Boolean).join(" · "),
    connectionSucceeded(connection) ? "bg-success" : "bg-destructive",
    `${connectionStatusLabel(connection)}${host ? ` · ${host}` : ""}. No model was invoked; inference compatibility is unverified.`,
  );
}

export const shouldAutomaticallyTestConnection = (
  settings: Pick<Settings, "setupCompleted"> | null,
  checked: boolean,
  testing: boolean,
): boolean => Boolean(settings?.setupCompleted && !checked && !testing);

export const connectionSucceeded = (result: ConnectionResult): boolean =>
  result.errorKind === ConnectionErrorKind.$zero;

export const connectionCancelled = (
  result: ConnectionResult | null | undefined,
): boolean => result?.errorKind === ConnectionErrorKind.ConnectionErrorCancelled;

export const connectionStatusLabel = (
  result: ConnectionResult | null,
): string => {
  if (!result) return "Not checked";
  if (connectionSucceeded(result)) {
    return result.probe === ConnectionProbe.ConnectionProbeHealth
      ? "Reachable"
      : "Reachable, lists its models";
  }
  switch (result.errorKind) {
    case ConnectionErrorKind.ConnectionErrorCredentialMissing:
      return "Credential required";
    case ConnectionErrorKind.ConnectionErrorCredentialUnavailable:
      return "Credential unavailable";
    case ConnectionErrorKind.ConnectionErrorDNS:
      return "Name not found";
    case ConnectionErrorKind.ConnectionErrorTLS:
      return "TLS failed";
    case ConnectionErrorKind.ConnectionErrorHTTP:
      return result.httpStatus ? `HTTP ${result.httpStatus}` : "HTTP failed";
    case ConnectionErrorKind.ConnectionErrorResponseTooLarge:
      return "Response too large";
    case ConnectionErrorKind.ConnectionErrorResponse:
      return "Invalid response";
    case ConnectionErrorKind.ConnectionErrorInvalidURL:
      return "Invalid endpoint";
    case ConnectionErrorKind.ConnectionErrorInvalidSettings:
      return "Check failed";
    case ConnectionErrorKind.ConnectionErrorTimeout:
      return "Timed out";
    case ConnectionErrorKind.ConnectionErrorCancelled:
      return "Check cancelled";
    case ConnectionErrorKind.ConnectionErrorRuntimeUnavailable:
      return "Runtime unavailable";
    default:
      return "Network failed";
  }
};

export const connectionDescription = (
  result: ConnectionResult,
  platform = "windows",
): string => {
  if (connectionSucceeded(result)) {
    return result.probe === ConnectionProbe.ConnectionProbeHealth
      ? "The configured health endpoint responded successfully. No model was invoked; inference compatibility is unverified."
      : "A valid model list was received. No model was invoked; inference compatibility is unverified.";
  }
  switch (result.errorKind) {
    case ConnectionErrorKind.ConnectionErrorCredentialMissing:
      return "Enter an API key before checking this endpoint.";
    case ConnectionErrorKind.ConnectionErrorCredentialUnavailable:
      return `The stored API credential could not be read from ${platformPresentation(platform).credentialStore}.`;
    case ConnectionErrorKind.ConnectionErrorDNS:
      return "The endpoint name could not be resolved.";
    case ConnectionErrorKind.ConnectionErrorTLS:
      return "The endpoint could not establish a trusted TLS connection.";
    case ConnectionErrorKind.ConnectionErrorHTTP:
      return result.httpStatus
        ? `The endpoint responded with HTTP ${result.httpStatus}.`
        : "The endpoint returned an unsuccessful HTTP response.";
    case ConnectionErrorKind.ConnectionErrorResponseTooLarge:
      return "The metadata response exceeded the 1 MiB safety limit.";
    case ConnectionErrorKind.ConnectionErrorResponse:
      return result.probe === ConnectionProbe.ConnectionProbeHealth
        ? "The health response could not be read."
        : "The server responded, but its response could not be read as a valid model list.";
    case ConnectionErrorKind.ConnectionErrorInvalidURL:
      return "The configured endpoint could not be turned into a metadata URL.";
    case ConnectionErrorKind.ConnectionErrorInvalidSettings:
      return "Review the server settings. If the server uses an API key, re-enter it without spaces or tabs at either end.";
    case ConnectionErrorKind.ConnectionErrorTimeout:
      return "The metadata check did not respond within 15 seconds.";
    case ConnectionErrorKind.ConnectionErrorCancelled:
      return "The check ended before it could verify this server. Check again if needed.";
    case ConnectionErrorKind.ConnectionErrorRuntimeUnavailable:
      return "The selected local runtime is not ready. Wait for startup or start it in runtime management.";
    default:
      return "The endpoint could not be reached over the network.";
  }
};

export const connectionProbeLabel = (result: ConnectionResult): string =>
  result.probe === ConnectionProbe.ConnectionProbeHealth
    ? "GET /health"
    : "GET /models";

export const modelPresenceLabel = (result: ConnectionResult): string => {
  if (result.modelPresence === ModelPresence.ModelPresenceListed)
    return "Listed";
  if (result.modelPresence === ModelPresence.ModelPresenceNotListed)
    return "Not listed";
  return "Unavailable";
};
