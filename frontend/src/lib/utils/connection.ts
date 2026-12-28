import {
  ConnectionErrorKind,
  type ConnectionResult,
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
  request: Parameters<typeof explainFailure>[0] | null,
): TaskConnectionStatus {
  if (!request || details.busy || details.runtime?.ready === false)
    return status;
  const failure = explainFailure(request);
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

type TaskConnectionSource = {
  applied: SettingsEditor["applied"];
  checks: Pick<
    SettingsEditor["checks"],
    "resultFor" | "busyFor" | "runtimeFor"
  >;
};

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
    runtime: source.checks.runtimeFor(purpose),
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
    result: source.checks.resultFor(purpose),
    busy: source.checks.busyFor(purpose),
  };
}

export type TaskConnectionDetails = ReturnType<typeof taskConnectionDetails>;

export function taskConnectionStatus(
  mode: string,
  source: TaskConnectionSource,
  now: number,
): TaskConnectionStatus {
  const task = taskConnectionDetails(mode, source);
  const scope =
    mode === "tts"
      ? "Text to speech"
      : mode === "file"
        ? "Audio files"
        : "Dictation";
  const { result, host } = task;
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
  if (task.loading) return summary("Loading", "reading settings");
  if (!task.enabled) return summary("Off", "generation disabled");
  if (task.runtime && !task.runtime.ready) {
    const tone = task.runtime.presentation.tone;
    return summary(
      task.runtime.label,
      task.runtime.detail,
      tone === "danger"
        ? "bg-destructive"
        : tone === "accent"
          ? "bg-primary"
          : "bg-warning",
    );
  }
  if (task.busy) return summary("Checking", host);
  if (!result) return summary("Not checked", host);
  if (connectionCancelled(result))
    return summary(connectionStatusLabel(result), host);
  const minutes = Math.floor(
    Math.max(0, now - Date.parse(result.checkedAt)) / 60_000,
  );
  const hours = Math.floor(minutes / 60);
  const age =
    minutes < 1
      ? "checked just now"
      : minutes < 60
        ? `checked ${minutes}m ago`
        : hours < 24
          ? `checked ${hours}h ago`
          : `checked ${Math.floor(hours / 24)}d ago`;
  const reachable = connectionSucceeded(result);
  return summary(
    connectionStatusLabel(result),
    [host, age].filter(Boolean).join(" · "),
    reachable ? "bg-success" : "bg-destructive",
    connectionDescription(result, task.platform, task.selected?.hasCredential),
  );
}

export const connectionSucceeded = (result: ConnectionResult): boolean =>
  result.reachable && result.errorKind === ConnectionErrorKind.$zero;

export const connectionCancelled = (
  result: ConnectionResult | null | undefined,
): boolean => result?.errorKind === ConnectionErrorKind.ConnectionErrorCancelled;

const keyRefused = (result: ConnectionResult) =>
  result.httpStatus === 401 || result.httpStatus === 403;

/** What a check found, in a few words. */
export const connectionStatusLabel = (
  result: ConnectionResult | null,
): string => {
  if (!result) return "Not checked";
  if (connectionSucceeded(result)) return "Reachable";
  if (keyRefused(result)) return "API key refused";
  switch (result.errorKind) {
    case ConnectionErrorKind.ConnectionErrorCredentialMissing:
      return "API key missing";
    case ConnectionErrorKind.ConnectionErrorCredentialUnavailable:
      return "API key unavailable";
    case ConnectionErrorKind.ConnectionErrorDNS:
      return "Address not found";
    case ConnectionErrorKind.ConnectionErrorTLS:
      return "Certificate not trusted";
    case ConnectionErrorKind.ConnectionErrorHTTP:
      return "Server error";
    case ConnectionErrorKind.ConnectionErrorResponseTooLarge:
    case ConnectionErrorKind.ConnectionErrorResponse:
      return "Unexpected answer";
    case ConnectionErrorKind.ConnectionErrorInvalidURL:
    case ConnectionErrorKind.ConnectionErrorInvalidSettings:
      return "Address not usable";
    case ConnectionErrorKind.ConnectionErrorTimeout:
      return "No answer";
    case ConnectionErrorKind.ConnectionErrorCancelled:
      return "Check cancelled";
    case ConnectionErrorKind.ConnectionErrorRuntimeUnavailable:
      return "Not running";
    default:
      return "Not reachable";
  }
};

/** What a check found and what to do about it. `key` says one was sent. */
export const connectionDescription = (
  result: ConnectionResult,
  platform = "windows",
  key = true,
): string => {
  if (connectionSucceeded(result))
    return "The server answered. Checking does not run a model, so your first request is the real test.";
  if (keyRefused(result))
    return key
      ? "The server did not accept this API key."
      : "This server needs an API key.";
  switch (result.errorKind) {
    case ConnectionErrorKind.ConnectionErrorCredentialMissing:
      return "This server needs an API key.";
    case ConnectionErrorKind.ConnectionErrorCredentialUnavailable:
      return `The API key could not be read from ${platformPresentation(platform).credentialStore}.`;
    case ConnectionErrorKind.ConnectionErrorDNS:
      return "No server was found at this address. Check it for typos.";
    case ConnectionErrorKind.ConnectionErrorTLS:
      return "The server’s security certificate is not trusted by this computer.";
    case ConnectionErrorKind.ConnectionErrorHTTP:
      return `The server answered with an error (HTTP ${result.httpStatus}). Check the address, or try again later.`;
    case ConnectionErrorKind.ConnectionErrorResponseTooLarge:
    case ConnectionErrorKind.ConnectionErrorResponse:
      return "Something answered, but not in a form Freehand can read. Check the address and the server type.";
    case ConnectionErrorKind.ConnectionErrorInvalidURL:
      return "This address cannot be used. It should look like https://server.example/v1.";
    case ConnectionErrorKind.ConnectionErrorInvalidSettings:
      return "The server’s settings cannot be used. If it needs an API key, enter the key again without spaces at either end.";
    case ConnectionErrorKind.ConnectionErrorTimeout:
      return "The server did not answer in time. Check that it is running.";
    case ConnectionErrorKind.ConnectionErrorCancelled:
      return "The check was stopped before the server answered.";
    case ConnectionErrorKind.ConnectionErrorRuntimeUnavailable:
      return "The local model is not running. Start it under Local models.";
    default:
      return "Could not reach the server. Check the address and that it is running.";
  }
};
