/** What went wrong with a request, in terms of what the user can do about it. */
export type FailureCause =
  | "credential"
  | "not-found"
  | "refused"
  | "too-large"
  | "busy"
  | "server"
  | "unreachable"
  | "timeout"
  | "unreadable"
  | "microphone"
  | "other";

export interface Failure {
  cause: FailureCause;
  /** One line for deciding what to do next. */
  text: string;
  /** Extra diagnostic detail worth offering, or "" when text says it all. */
  detail: string;
}

/** Causes that say the selected server is not working, whatever its last check said. */
const SERVER_CAUSES: ReadonlySet<FailureCause> = new Set([
  "credential",
  "not-found",
  "server",
  "unreachable",
  "timeout",
]);
export const isServerFailure = (failure: Failure): boolean =>
  SERVER_CAUSES.has(failure.cause);

function httpFailure(status: number): Pick<Failure, "cause" | "text"> {
  if (status === 401 || status === 403)
    return {
      cause: "credential",
      text: "The server didn't accept the API key. Check it in Servers.",
    };
  if (status === 404)
    return {
      cause: "not-found",
      text: "The server doesn't have this model, or doesn't offer this at its address.",
    };
  if (status === 413)
    return {
      cause: "too-large",
      text: "The audio is too large for this server.",
    };
  if (status === 429)
    return {
      cause: "busy",
      text: "The server is busy or over its limit. Try again in a moment.",
    };
  if (status >= 500)
    return {
      cause: "server",
      text: `The server had a problem (${status}). Try again, or check the server.`,
    };
  return {
    cause: "refused",
    text: `The server refused the request (${status}). Check that the model supports this.`,
  };
}

const KINDS: Record<string, Pick<Failure, "cause" | "text">> = {
  invalid_settings: {
    cause: "other",
    text: "Review the server and model settings. If the server uses an API key, re-enter it in Servers without spaces or tabs at either end.",
  },
  invalid_file: {
    cause: "other",
    text: "Freehand could not read the audio. Try again, or select the file again if it changed.",
  },
  network: {
    cause: "unreachable",
    text: "Could not reach the server. Check that it is running.",
  },
  request: {
    cause: "unreachable",
    text: "Could not reach the server. Check its address.",
  },
  timeout: {
    cause: "timeout",
    text: "The server took too long to answer. Try again, or allow more time in Request settings.",
  },
  response: {
    cause: "unreachable",
    text: "The connection dropped before the server finished.",
  },
  request_too_large: {
    cause: "too-large",
    text: "The audio is too large to send.",
  },
  response_too_large: {
    cause: "unreadable",
    text: "The server's answer was too large to use.",
  },
  malformed_response: {
    cause: "unreadable",
    text: "The server answered, but not in a form Freehand can read. Check the server type and model.",
  },
  unexpected_response: {
    cause: "unreadable",
    text: "The server answered, but not in a form Freehand can read. Check the server type and model.",
  },
  empty_response: {
    cause: "unreadable",
    text: "The server answered without any text.",
  },
  incomplete_response: {
    cause: "unreadable",
    text: "The server stopped before it finished.",
  },
};

const LIVE_KINDS: Record<string, Pick<Failure, "cause" | "text">> = {
  timeout: {
    cause: "timeout",
    text: "The server took too long to answer. Check the server and try recording again.",
  },
  cancelled: {
    cause: "other",
    text: "Live transcription was cancelled.",
  },
  response: {
    cause: "server",
    text: "The server reported a live transcription error.",
  },
  credential_reflection: {
    cause: "server",
    text: "Freehand discarded the server’s answer because it contained the API key.",
  },
};

/**
 * Turns a bounded backend failure ("http (401): …") into a sentence. Messages
 * the application already wrote for people pass through unchanged.
 */
export function explainFailure(
  message: string | undefined,
  fallback = "Something went wrong. Try again.",
): Failure {
  const text = message?.trim() ?? "";
  if (!text) return { cause: "other", text: fallback, detail: "" };
  const microphone = /^Microphone: (.+)$/s.exec(text)?.[1];
  if (microphone)
    return {
      cause: "microphone",
      text: "The microphone stopped or is unavailable. Check that it is connected.",
      detail: microphone,
    };
  const live = /^Live transcription: (.+)$/s.exec(text)?.[1];
  const detail = live ?? text;
  const match = /^([a-z_]+)(?: \((\d{3})\))?: /.exec(detail);
  if (match) {
    const kind = match[1];
    const known =
      kind === "http" && match[2]
        ? httpFailure(Number(match[2]))
        : (live ? LIVE_KINDS[kind] : undefined) ?? KINDS[kind];
    if (known) return { ...known, detail };
  }
  if (live)
    return {
      cause: "unreachable",
      text: "Live transcription stopped. Check that the server is running, accepts your key, and supports live transcription for this model.",
      detail: live,
    };
  return { cause: "other", text, detail: "" };
}
