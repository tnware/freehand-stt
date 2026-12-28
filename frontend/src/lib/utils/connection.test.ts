import { describe, expect, it } from "vitest";
import { settings } from "$lib/stores/session-fixtures";
import { render } from "svelte/server";
import { ID, type Profile } from "$bindings/compatibility";
import CompatibilityProfilePicker from "$lib/components/settings/CompatibilityProfilePicker.svelte";

describe("compatibility profile picker options", () => {
  it("keeps an unavailable selection visible with an explanation, without changing it", () => {
    const props = {
      id: "test-compatibility",
      value: ID.LocalAI,
      profiles: [
        {
          id: ID.LocalAI,
          label: "LocalAI",
          available: false,
          description: "Dedicated support is not implemented.",
          capabilities: {} as Profile["capabilities"],
        },
      ],
    };
    const { body } = render(CompatibilityProfilePicker, { props });
    expect(body).toContain("LocalAI");
    expect(body).toContain("Dedicated support is not implemented.");
    expect(props.value).toBe(ID.LocalAI);
  });
});
import {
  ConnectionErrorKind,
  ConnectionProbe,
  type ConnectionResult,
} from "$lib/state";
import {
  connectionDescription,
  connectionStatusLabel,
  connectionSucceeded,
  taskConnectionStatus,
} from "$lib/utils/connection";

const result = (errorKind = ConnectionErrorKind.$zero): ConnectionResult => ({
  reachable: errorKind === ConnectionErrorKind.$zero,
  probe: ConnectionProbe.ConnectionProbeModels,
  httpStatus: errorKind === ConnectionErrorKind.ConnectionErrorHTTP ? 401 : 200,
  latencyMilliseconds: 12,
  errorKind,
  checkedAt: "2026-08-30T15:00:00Z",
  modelIDs: ["speech/stt"],
});

describe("connection metadata presentation", () => {
  const status = (
    mode: string,
    check: ConnectionResult | null,
    { busy = false, enabled = true } = {},
  ) =>
    taskConnectionStatus(
      mode,
      {
        applied: {
          ...settings,
          baseURL: "https://stt.test/v1",
          voiceTranscription: {
            ...settings.voiceTranscription,
            baseURL: "https://stt.test/v1",
          },
          textToSpeech: {
            ...settings.textToSpeech,
            enabled,
            baseURL: "https://tts.test/v1",
          },
        },
        checks: {
          resultFor: (purpose) =>
            purpose === { voice: "voice", file: "stt", tts: "speech" }[mode]
              ? check
              : null,
          busyFor: () => busy,
          runtimeFor: () => null,
        },
      },
      Date.parse("2026-08-30T15:01:00Z"),
    );

  it.each(["voice", "file", "tts"])("reports the server %s uses", (mode) => {
    const shown = status(mode, result());
    expect(shown.dot).toBe("bg-success");
    expect(shown.detail).toContain(mode === "tts" ? "tts.test" : "stt.test");
    expect(shown.detail).toMatch(/\b1m\b/);
    expect(
      status(mode, result(ConnectionErrorKind.ConnectionErrorTimeout)).dot,
    ).toBe("bg-destructive");
  });

  it("only shows success for a finished check that worked", () => {
    const cancelled = result(ConnectionErrorKind.ConnectionErrorCancelled);
    for (const shown of [
      status("voice", null),
      status("voice", cancelled),
      status("voice", null, { busy: true }),
      status("tts", result(), { enabled: false }),
    ])
      expect(shown.dot).toBe("bg-muted-foreground");
  });

  it("recognizes a successful metadata-only model probe", () => {
    const value = result();
    expect(connectionSucceeded(value)).toBe(true);
  });

  it("accepts a server that only answers its health check", () => {
    const value = {
      ...result(),
      probe: ConnectionProbe.ConnectionProbeHealth,
      modelIDs: [],
    };
    expect(connectionSucceeded(value)).toBe(true);
  });

  it("does not label an HTTP 200 malformed model list as a successful check", () => {
    const value = {
      ...result(ConnectionErrorKind.ConnectionErrorResponse),
      reachable: true,
      httpStatus: 200,
      modelIDs: [],
    };
    expect(connectionSucceeded(value)).toBe(false);
    expect(connectionStatusLabel(value)).not.toBe(connectionStatusLabel(result()));
  });

  it("accepts an empty valid inventory without claiming the model is listed", () => {
    const value = {
      ...result(),
      modelIDs: [],
    };
    expect(connectionSucceeded(value)).toBe(true);
  });

  it("explains every kind of failure and passes the server's status through", () => {
    const values = Object.values(ConnectionErrorKind)
      .filter((kind) => kind !== ConnectionErrorKind.$zero)
      .map((kind) => result(kind));
    for (const value of values) {
      expect(connectionSucceeded(value)).toBe(false);
      expect(connectionDescription(value)).not.toBe("");
    }
    expect(
      connectionDescription({
        ...result(ConnectionErrorKind.ConnectionErrorHTTP),
        httpStatus: 503,
      }),
    ).toContain("503");
  });
});
