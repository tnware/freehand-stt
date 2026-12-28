import { describe, expect, it, vi } from "vitest";
import { CancellablePromise } from "@wailsio/runtime";
import { Purpose } from "$bindings/savedconnection";
import { ID } from "$bindings/compatibility";
import { ProviderID, type InstanceStatus } from "$bindings/managedruntime";
import {
  AuthenticationMode,
  type ConnectionResult,
  type Settings,
} from "$lib/state";
import { ServerChecks } from "./server-checks.svelte";
import { connectionResult, settings as fixture } from "./session-fixtures";

const server = (id: string, managedInstanceID?: string) => ({
  id,
  builtIn: !!managedInstanceID,
  name: id,
  uses: Object.values(Purpose).filter(Boolean),
  hasCredential: false,
  details: {
    managedInstanceID,
    compatibilityProfile: ID.Generic,
    baseURL: `https://${id}.example.test/v1`,
    allowInsecureHTTP: false,
    authenticationMode: AuthenticationMode.AuthenticationModeNone,
    healthPath: "",
    headers: {},
  },
});

function setup(
  test = vi.fn((_id: string) => CancellablePromise.resolve(connectionResult)),
) {
  const settings: Settings = $state({
    ...structuredClone(fixture),
    savedConnections: {
      selected: { voice: "a", stt: "a", cleanup: "b" },
      entries: [server("a"), server("b"), server("local", "engine")],
    },
  });
  const blocked = $state({ value: false });
  const runtime = $state({ row: undefined as InstanceStatus | undefined });
  const checks = new ServerChecks(
    test,
    () => settings,
    () => blocked.value,
    { statusFor: () => runtime.row, pendingFor: () => "" },
  );
  return { checks, settings, test, blocked, runtime };
}

describe("ServerChecks", () => {
  it("checks a server once for every feature that uses it", async () => {
    const { checks, test } = setup();
    await checks.ensure(Purpose.Voice);
    await checks.ensure(Purpose.Transcription);
    expect(test).toHaveBeenCalledOnce();
    expect(test).toHaveBeenCalledWith("a");
    expect(checks.statusFor(Purpose.Transcription)).toBe("ready");
    expect(checks.statusFor(Purpose.Cleanup)).toBe("idle");
    expect(checks.statusFor(Purpose.Speech)).toBe("idle");
  });

  it("lists only the models that suit a feature", async () => {
    const { checks, settings } = setup(
      vi.fn(() =>
        CancellablePromise.resolve({
          ...connectionResult,
          modelIDs: ["asr", "tts", "legacy"],
          models: [
            { id: "asr", capability: "transcription", device: "cuda" },
            { id: "tts", capability: "speech", device: "cuda" },
            { id: "legacy", capability: "", device: "" },
          ],
        }),
      ),
    );
    settings.savedConnections.selected!.speech = "a";
    await checks.check("a");
    expect(checks.resultFor(Purpose.Voice)?.modelIDs).toEqual([
      "asr",
      "legacy",
    ]);
    expect(checks.resultFor(Purpose.Speech)?.modelIDs).toEqual([
      "tts",
      "legacy",
    ]);
    expect(checks.result("a")?.modelIDs).toEqual(["asr", "tts", "legacy"]);
  });

  it("does not repeat a failed check until someone asks", async () => {
    const { checks, test } = setup(
      vi.fn(() => CancellablePromise.reject(new Error("offline"))),
    );
    await checks.ensure(Purpose.Voice);
    await checks.ensure(Purpose.Voice);
    expect(checks.statusFor(Purpose.Voice)).toBe("failed");
    expect(test).toHaveBeenCalledOnce();
    await checks.ensure(Purpose.Voice, true);
    expect(test).toHaveBeenCalledTimes(2);
  });

  it.each([
    [
      "its address changes",
      ({ settings }: ReturnType<typeof setup>) => {
        settings.savedConnections.entries![0].details.baseURL =
          "https://moved.example.test/v1";
      },
    ],
    [
      "its key may have changed",
      ({ checks }: ReturnType<typeof setup>) => checks.forget("a"),
    ],
  ])("forgets an answer, even a late one, once %s", async (_name, change) => {
    const late = CancellablePromise.withResolvers<ConnectionResult>();
    const test = vi.fn((_id: string) => late.promise);
    const context = setup(test);
    const { checks } = context;
    const pending = checks.check("a");
    expect(checks.busy("a")).toBe(true);
    change(context);
    late.resolve(connectionResult);
    await pending;
    expect(checks.status("a")).toBe("idle");
    test.mockImplementation(() => CancellablePromise.resolve(connectionResult));
    await checks.ensure(Purpose.Voice);
    expect(checks.status("a")).toBe("ready");
  });

  it("waits for a local model to run, and checks again after a restart", async () => {
    const { checks, settings, runtime, test } = setup();
    settings.savedConnections.selected!.voice = "local";
    const row = (
      state: InstanceStatus["status"]["state"],
      id: number,
    ): InstanceStatus => ({
      instance: {
        id: "engine",
        name: "Local",
        model: "selected",
        provider: ProviderID.NeMoSpeechCPP,
        autoStart: false,
      },
      activeModel: state === "running" ? "selected" : "",
      status: {
        state,
        supported: true,
        enabled: true,
        selectedModel: "selected",
        realtime: false,
        backend: "cpu",
        version: "0.1.0",
        progress: -1,
        updateAvailable: false,
        phase: "",
        error: "",
        models: [],
        acquisition: { phase: "", bytes: 0, totalBytes: 0 },
        operation: {
          id,
          kind: "start",
          model: "selected",
          outcome: state === "running" ? "succeeded" : "running",
          error: "",
        },
      },
    });
    runtime.row = row("starting", 1);
    await checks.ensure(Purpose.Voice);
    expect(test).not.toHaveBeenCalled();
    runtime.row = row("running", 1);
    await checks.ensure(Purpose.Voice);
    await checks.ensure(Purpose.Voice);
    expect(test).toHaveBeenCalledOnce();
    runtime.row = row("running", 2);
    await checks.ensure(Purpose.Voice);
    expect(test).toHaveBeenCalledTimes(2);
  });

  it("keeps the answer a server gave just before it was saved", async () => {
    const { checks, test, blocked } = setup();
    checks.record("b", connectionResult);
    await checks.ensure(Purpose.Cleanup);
    expect(checks.statusFor(Purpose.Cleanup)).toBe("ready");
    blocked.value = true;
    await checks.check("a");
    await checks.check("deleted");
    expect(test).not.toHaveBeenCalled();
  });
});
