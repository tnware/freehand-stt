import { describe, expect, it } from "vitest";
import { explainFailure, isServerFailure } from "$lib/utils/failure";

describe("failure explanations", () => {
  it.each([
    ["http (401): transcription request failed", "credential", true],
    ["http (404): transcription request failed", "not-found", true],
    ["http (500): transcription request failed", "server", true],
    ["http (429): transcription request failed", "busy", false],
    ["http (400): transcription request failed", "refused", false],
    ["network: transcription failed", "unreachable", true],
    ["timeout: transcription timed out", "timeout", true],
    ["malformed_response: bad", "unreadable", false],
    ["invalid_settings: credential is invalid", "other", false],
    ["invalid_file: audio file changed size", "other", false],
    ["Microphone: no device", "microphone", false],
    ["Live transcription: could not connect", "unreachable", true],
    ["Live transcription: http (401): refused", "credential", true],
    ["Live transcription: timeout: no final result", "timeout", true],
    ["Live transcription: cancelled: session closed", "other", false],
    ["Live transcription: invalid_settings: credential is invalid", "other", false],
    ["Live transcription: response: server error", "server", true],
    ["Live transcription: malformed_response: invalid event", "unreadable", false],
  ] as const)("classifies %s", (message, cause, server) => {
    const failure = explainFailure(message);
    expect(failure.cause).toBe(cause);
    expect(isServerFailure(failure)).toBe(server);
    // The raw classification stays available, but never as the explanation.
    expect(failure.text).not.toContain(message);
    expect(message).toContain(failure.detail);
  });

  it("keeps text the application already wrote for people", () => {
    const written = "Cannot start recording. Finish the audio file first.";
    expect(explainFailure(written)).toEqual({
      cause: "other",
      text: written,
      detail: "",
    });
  });

  it("falls back when the backend gave no reason", () => {
    expect(explainFailure(undefined, "Nothing arrived.").text).toBe(
      "Nothing arrived.",
    );
  });
});
