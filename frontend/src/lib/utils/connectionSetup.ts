import {
  Purpose,
  type Catalog,
  type Connection,
} from "$bindings/savedconnection";
import { ID } from "$bindings/compatibility";
import type { Settings } from "$lib/state";
import { modelFor } from "./modelSettings";

const parse = (value: string): URL | null => {
  try {
    return new URL(value.trim());
  } catch {
    return null;
  }
};

const loopbackHost = (host: string) =>
  host === "localhost" ||
  host.endsWith(".localhost") ||
  host === "[::1]" ||
  /^127\.\d+\.\d+\.\d+$/.test(host);

const privateHost = (host: string) =>
  loopbackHost(host) ||
  /^10\.\d+\.\d+\.\d+$/.test(host) ||
  /^192\.168\.\d+\.\d+$/.test(host) ||
  /^172\.(1[6-9]|2\d|3[01])\.\d+\.\d+$/.test(host) ||
  host.endsWith(".local") ||
  host.endsWith(".lan");

/**
 * Where an unencrypted address leads. Traffic to this computer never leaves it;
 * anything else needs the user's explicit permission before saving.
 */
export function plainHTTPReach(baseURL: string): "computer" | "network" | null {
  const url = parse(baseURL);
  if (url?.protocol !== "http:") return null;
  return loopbackHost(url.hostname) ? "computer" : "network";
}

/** Completes an address typed without a scheme, as people read it off a server. */
export function completeServerURL(value: string): string {
  // "http:/host" would otherwise be read as a host named "http".
  const typed = value.trim().replace(/^(https?):\/*(?=[^/])/i, "$1://");
  if (!typed || typed.includes("://") || /\s/.test(typed)) return typed;
  const url = parse(`http://${typed}`);
  if (!url?.hostname) return typed;
  return `${privateHost(url.hostname) ? "http" : "https"}://${typed}`;
}

/**
 * A name for people who do not care to choose one, unique in the catalog. The
 * address says little about a server on this computer, so its type names it.
 */
export function suggestedConnectionName(
  server: { baseURL: string; compatibilityProfile: ID },
  taken: readonly string[],
  types?: Settings["compatibilityProfiles"],
): string {
  const url = parse(server.baseURL);
  if (!url?.hostname) return "";
  const type =
    server.compatibilityProfile !== ID.Generic &&
    [types?.transcription, types?.postProcessing, types?.speech]
      .flatMap((list) => list ?? [])
      .find(({ id }) => id === server.compatibilityProfile)?.label;
  const base = (
    loopbackHost(url.hostname) ? type || url.host : url.hostname
  ).slice(0, 60);
  const used = new Set(taken.map((name) => name.toLocaleLowerCase()));
  let name = base;
  for (let n = 2; used.has(name.toLocaleLowerCase()); n++)
    name = `${base} ${n}`;
  return name;
}

export const manualConnectionNames = (catalog: Catalog | undefined) =>
  (catalog?.entries ?? [])
    .filter((entry) => !entry.builtIn)
    .map((entry) => entry.name);

/** One server normally handles both, so a new one is offered to both. */
export function defaultConnectionUses(purpose: Purpose): Purpose[] {
  return purpose === Purpose.Voice || purpose === Purpose.Transcription
    ? [Purpose.Voice, Purpose.Transcription]
    : [purpose];
}

/** Whether this backend can do the task, whatever the user has enabled so far. */
export function connectionCanServe(
  settings: Settings,
  connection: Connection,
  purpose: Purpose,
): boolean {
  if (connection.uses?.includes(purpose)) return true;
  // A built-in connection's uses come from its installed model.
  if (connection.builtIn || connection.details.managedInstanceID) return false;
  const catalog = settings.compatibilityProfiles;
  const profiles =
    purpose === Purpose.Cleanup
      ? catalog?.postProcessing
      : purpose === Purpose.Speech
        ? catalog?.speech
        : catalog?.transcription;
  return !!profiles?.some(
    (profile) =>
      profile.id === connection.details.compatibilityProfile &&
      profile.available,
  );
}

export type ReusableConnection = {
  connection: Connection;
  /** The model the other workflow uses there; empty when it cannot carry over. */
  model: string;
  from: Purpose;
};

/** What the other transcription workflow already uses, when this one has nothing. */
export function reusableConnection(
  settings: Settings,
  purpose: Purpose,
): ReusableConnection | null {
  if (purpose !== Purpose.Voice && purpose !== Purpose.Transcription)
    return null;
  if (settings.savedConnections.selected?.[purpose]) return null;
  const from =
    purpose === Purpose.Voice ? Purpose.Transcription : Purpose.Voice;
  const id = settings.savedConnections.selected?.[from];
  const connection = settings.savedConnections.entries?.find(
    (entry) => entry.id === id,
  );
  if (!connection || !connectionCanServe(settings, connection, purpose))
    return null;
  // A realtime model speaks a protocol audio files never use.
  const realtime =
    from === Purpose.Voice && settings.voiceTranscription.realtime;
  return { connection, from, model: realtime ? "" : modelFor(settings, from) };
}
