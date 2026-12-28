import { describe, expect, it } from "vitest";
import { Source, type Failure as Reported } from "$bindings/failure";
import {
  explainFailure,
  isServerFailure,
  type FailureCause,
} from "$lib/utils/failure";

describe("failure explanations", () => {
  it.each([
    [{ source: Source.Request, kind: "http", httpStatus: 401 }, "credential", true],
    [{ source: Source.Request, kind: "http", httpStatus: 404 }, "not-found", true],
    [{ source: Source.Request, kind: "http", httpStatus: 500 }, "server", true],
    [{ source: Source.Request, kind: "http", httpStatus: 429 }, "busy", false],
    [{ source: Source.Request, kind: "http", httpStatus: 400 }, "refused", false],
    [{ source: Source.Request, kind: "network" }, "unreachable", true],
    [{ source: Source.Request, kind: "timeout" }, "timeout", true],
    [{ source: Source.Request, kind: "malformed_response" }, "unreadable", false],
    [{ source: Source.Request, kind: "invalid_settings" }, "other", false],
    [{ source: Source.Request, kind: "invalid_file" }, "other", false],
    [{ source: Source.Microphone }, "microphone", false],
    [{ source: Source.Live }, "unreachable", true],
    [{ source: Source.Live, kind: "http", httpStatus: 401 }, "credential", true],
    [{ source: Source.Live, kind: "timeout" }, "timeout", true],
    [{ source: Source.Live, kind: "cancelled" }, "other", false],
    [{ source: Source.Live, kind: "invalid_settings" }, "other", false],
    [{ source: Source.Live, kind: "response" }, "server", true],
    [{ source: Source.Live, kind: "malformed_response" }, "unreadable", false],
  ] as [Reported, FailureCause, boolean][])("classifies %o", (failure, cause, server) => {
    const message = "raw client text";
    const explained = explainFailure({ failure, message });
    expect(explained.cause).toBe(cause);
    expect(isServerFailure(explained)).toBe(server);
    // The client's own text stays available, but never as the explanation.
    expect(explained.text).not.toContain(message);
    expect(explained.detail).toBe(message);
  });

  it("keeps text the application already wrote for people", () => {
    const written = "Cannot start recording. Finish the audio file first.";
    expect(explainFailure({ message: written })).toEqual({
      cause: "other",
      text: written,
      detail: "",
    });
  });

  it("knows a refused word list from a refused model", () => {
    const refused = { failure: { source: Source.Vocabulary }, message: "Too long." };
    expect(explainFailure(refused)).toEqual({
      cause: "vocabulary",
      text: "Too long.",
      detail: "",
    });
  });

  it("falls back when the backend gave no reason", () => {
    expect(explainFailure({}, "Nothing arrived.").text).toBe(
      "Nothing arrived.",
    );
  });
});
