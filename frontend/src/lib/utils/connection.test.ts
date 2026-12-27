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
  ModelPresence,
  type ConnectionResult,
} from "$lib/state";
import {
  connectionDescription,
  connectionProbeLabel,
  connectionStatusLabel,
  connectionSucceeded,
  modelPresenceLabel,
  shouldAutomaticallyTestConnection,
  taskConnectionStatus,
} from "$lib/utils/connection";

const result = (errorKind = ConnectionErrorKind.$zero): ConnectionResult => ({
  reachable: errorKind === ConnectionErrorKind.$zero,
  probe: ConnectionProbe.ConnectionProbeModels,
  requestedURL: "https://example.test/v1/models",
  httpStatus: errorKind === ConnectionErrorKind.ConnectionErrorHTTP ? 401 : 200,
  latencyMilliseconds: 12,
  errorKind,
  checkedAt: "2026-08-30T15:00:00Z",
  modelPresence: ModelPresence.ModelPresenceListed,
  modelIDs: ["speech/stt"],
});

describe("connection metadata presentation", () => {
  it.each(["voice", "file", "tts"])("scopes %s metadata to its own endpoint", (mode) => {
    const status = taskConnectionStatus(
      mode,
      {
        applied: {
          ...settings,
          baseURL: "https://stt.test/v1",
          voiceTranscription: { ...settings.voiceTranscription, baseURL: "https://stt.test/v1" },
          textToSpeech: {
            ...settings.textToSpeech,
            enabled: true,
            baseURL: "https://tts.test/v1",
          },
        },
        connectionResultStale: () => false,
        currentVoiceConnection: result(),
        voiceConnectionTesting: false,
        connection: result(),
        ttsConnection: result(ConnectionErrorKind.ConnectionErrorTimeout),
        sttConnectionStale: false,
        ttsConnectionStale: false,
        sttConnectionTesting: false,
        ttsConnectionTesting: false,
      },
      Date.parse("2026-08-30T15:01:00Z"),
    );
    expect(status.dot).toBe(mode === "tts" ? "bg-destructive" : "bg-success");
    expect(status.detail).toContain(mode === "tts" ? "tts.test" : "stt.test");
    expect(status.detail).toMatch(/\b1m\b/);
  });
  it.each([
    {
      mode: "tts",
      stt: result(ConnectionErrorKind.ConnectionErrorTimeout),
      tts: result(),
      stale: false,
      testing: false,
      enabled: true,
      state: "reachable",
    },
    {
      mode: "tts",
      stt: result(),
      tts: null,
      stale: false,
      testing: false,
      enabled: true,
      state: "unchecked",
    },
    {
      mode: "voice",
      stt: null,
      tts: result(),
      stale: false,
      testing: false,
      enabled: true,
      state: "unchecked",
    },
    {
      mode: "voice",
      stt: result(ConnectionErrorKind.ConnectionErrorCancelled),
      tts: null,
      stale: false,
      testing: false,
      enabled: true,
      state: "cancelled",
    },
    {
      mode: "tts",
      stt: result(),
      tts: result(),
      stale: true,
      testing: false,
      enabled: true,
      state: "changed",
    },
    {
      mode: "file",
      stt: result(),
      tts: result(),
      stale: true,
      testing: false,
      enabled: true,
      state: "changed",
    },
    {
      mode: "voice",
      stt: null,
      tts: result(),
      stale: true,
      testing: false,
      enabled: true,
      state: "changed",
    },
    {
      mode: "tts",
      stt: result(),
      tts: null,
      stale: true,
      testing: false,
      enabled: true,
      state: "changed",
    },
    {
      mode: "tts",
      stt: result(),
      tts: result(),
      stale: true,
      testing: true,
      enabled: true,
      state: "checking",
    },
    {
      mode: "voice",
      stt: result(),
      tts: result(),
      stale: false,
      testing: true,
      enabled: true,
      state: "checking",
    },
    {
      mode: "tts",
      stt: result(),
      tts: result(),
      stale: false,
      testing: false,
      enabled: false,
      state: "off",
    },
  ])(
    "keeps $mode metadata truthful: $state",
    ({ mode, stt, tts, stale, testing, enabled, state }) => {
      const status = taskConnectionStatus(
        mode,
        {
          applied: {
            ...settings,
            baseURL: "https://stt.test/v1",
            voiceTranscription: { ...settings.voiceTranscription, baseURL: "https://stt.test/v1" },
            textToSpeech: {
              ...settings.textToSpeech,
              enabled,
              baseURL: "https://tts.test/v1",
            },
          },
          connectionResultStale: () => mode === "voice" && stale,
          currentVoiceConnection: stt,
          voiceConnectionTesting: mode === "voice" && testing,
          connection: stt,
          ttsConnection: tts,
          sttConnectionStale: mode !== "tts" && stale,
          ttsConnectionStale: mode === "tts" && stale,
          sttConnectionTesting: mode !== "tts" && testing,
          ttsConnectionTesting: mode === "tts" && testing,
        },
        Date.parse("2026-08-30T15:01:00Z"),
      );
      // Only a current, successful check may look like success.
      expect(status.dot).toBe(
        state === "reachable"
          ? "bg-success"
          : state === "changed"
            ? "bg-warning"
            : "bg-muted-foreground",
      );
    },
  );

  it("never probes an endpoint automatically before setup is complete", () => {
    expect(shouldAutomaticallyTestConnection({ setupCompleted: false }, false, false)).toBe(false);
    expect(shouldAutomaticallyTestConnection({ setupCompleted: true }, false, false)).toBe(true);
    expect(shouldAutomaticallyTestConnection({ setupCompleted: true }, true, false)).toBe(false);
    expect(shouldAutomaticallyTestConnection({ setupCompleted: true }, false, true)).toBe(false);
  });

  it("recognizes a successful metadata-only model probe", () => {
    const value = result();
    expect(connectionSucceeded(value)).toBe(true);
    expect(connectionProbeLabel(value)).toContain("/models");
  });

  it("distinguishes health reachability from model inventory validation", () => {
    const value = {
      ...result(),
      probe: ConnectionProbe.ConnectionProbeHealth,
      modelPresence: ModelPresence.ModelPresenceUnavailable,
      modelIDs: [],
    };
    expect(connectionSucceeded(value)).toBe(true);
    expect(connectionStatusLabel(value)).not.toBe(connectionStatusLabel(result()));
  });

  it("does not label an HTTP 200 malformed model list as a successful check", () => {
    const value = {
      ...result(ConnectionErrorKind.ConnectionErrorResponse),
      reachable: true,
      httpStatus: 200,
      modelPresence: ModelPresence.ModelPresenceUnavailable,
      modelIDs: [],
    };
    expect(connectionSucceeded(value)).toBe(false);
    expect(connectionStatusLabel(value)).not.toBe(connectionStatusLabel(result()));
  });

  it("accepts an empty valid inventory without claiming the model is listed", () => {
    const value = {
      ...result(),
      modelPresence: ModelPresence.ModelPresenceNotListed,
      modelIDs: [],
    };
    expect(connectionSucceeded(value)).toBe(true);
    expect(modelPresenceLabel(value)).not.toBe(modelPresenceLabel(result()));
  });

  it("tells every kind of failure apart and passes the server's status through", () => {
    const values = Object.values(ConnectionErrorKind)
      .filter((kind) => kind !== ConnectionErrorKind.$zero)
      .map((kind) => result(kind));
    for (const value of values) {
      expect(connectionSucceeded(value)).toBe(false);
      expect(connectionDescription(value)).not.toBe("");
    }
    expect(new Set(values.map((value) => connectionDescription(value))).size).toBe(values.length);
    expect(
      connectionStatusLabel(result(ConnectionErrorKind.ConnectionErrorHTTP)),
    ).toContain("401");
  });
});
