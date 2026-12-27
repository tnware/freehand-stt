import { describe, expect, it, vi } from "vitest";
import { render } from "svelte/server";
import {
  ProviderID,
  type Instance,
  type Model,
  type Status,
} from "$bindings/managedruntime";
import { ID as CompatibilityID } from "$bindings/compatibility";
import { AuthenticationMode } from "$bindings/config";
import { Purpose, type Connection } from "$bindings/savedconnection";
import ConnectionList from "$lib/components/settings/ConnectionList.svelte";
import { runtimePresentation } from "./managedRuntime";
import { runtimeConnectionModels } from "./runtimeConnectionModels";

const instance: Instance = {
  id: "nemo",
  name: "Local speech",
  provider: ProviderID.NeMoSpeechCPP,
  model: "asr",
  speechModel: "tts",
  autoStart: false,
};
const model = (id: string, installed: boolean): Model => ({
  id,
  name: id === "asr" ? "Primary recognition" : "Optional speech",
  installed,
  description: "",
  sizeBytes: 1,
  recommended: true,
  updateAvailable: false,
  requiresUpdate: false,
  realtime: false,
  profile: "generic",
  contracts: [],
});
const status = (primary = false, speech = false): Status => ({
  supported: true,
  state: "installed",
  enabled: false,
  realtime: false,
  selectedModel: "asr",
  selectedSpeechModel: "tts",
  backend: "cpu",
  version: "fixture",
  progress: -1,
  updateAvailable: false,
  phase: "",
  error: "",
  acquisition: { phase: "", bytes: 0, totalBytes: 0 },
  operation: { id: 0, kind: "", model: "", outcome: "", error: "" },
  models: [model("asr", primary), model("tts", speech)],
});
const connection: Connection = {
  id: "builtin-nemo",
  name: "Local speech",
  builtIn: true,
  uses: [Purpose.Voice, Purpose.Speech],
  hasCredential: false,
  details: {
    managedInstanceID: "nemo",
    compatibilityProfile: CompatibilityID.NeMoSpeechV1,
    baseURL: "http://127.0.0.1:8178",
    allowInsecureHTTP: false,
    authenticationMode: AuthenticationMode.AuthenticationModeNone,
    healthPath: "/health",
    headers: {},
  },
};

describe("runtime connection model readiness", () => {
  it("checks the speaker model only when selected", () => {
    const live = status(true, true);
    live.models!.push(model("speakers", false));
    const selected = { ...instance, diarizationModel: "speakers" };
    expect(runtimeConnectionModels(instance, live).downloaded).toBe(true);
    expect(runtimeConnectionModels(selected, live)).toMatchObject({
      downloaded: false,
      summary: "Speaker model not downloaded",
      diarization: { id: "speakers", missing: true },
    });
    live.models![2].installed = true;
    expect(runtimeConnectionModels(selected, live).downloaded).toBe(true);
  });

  it.each([
    [false, true],
    [true, false],
    [false, false],
    [true, true],
  ])(
    "keeps runtime installation separate with primary=%s speech=%s",
    (primary, speech) => {
      const live = status(primary, speech);
      const view = runtimeConnectionModels(instance, live);
      expect(view.downloaded).toBe(primary && speech);
      expect(view.primary).toMatchObject({
        downloaded: primary,
        missing: !primary,
      });
      expect(view.speech).toMatchObject({
        downloaded: speech,
        missing: !speech,
      });
      expect(live.state).toBe("installed");
    },
  );

  it("does not require an unselected speech model or treat recommendations as selections", () => {
    expect(
      runtimeConnectionModels({ ...instance, speechModel: "" }, status(true))
        .downloaded,
    ).toBe(true);
    const empty = runtimeConnectionModels(
      { ...instance, model: "", speechModel: "" },
      status(true, true),
    );
    expect(empty).toMatchObject({
      primary: null,
      speech: null,
      downloaded: false,
    });
  });

  it("uses saved IDs despite a stale selectedModel and never treats catalog metadata as download proof", () => {
    const saved = { ...instance, model: "other-asr", speechModel: "" };
    const view = runtimeConnectionModels(saved, status(true, true), [
      model("other-asr", true),
    ]);
    expect(view.downloaded).toBe(false);
    expect(view.primary).toMatchObject({
      id: "other-asr",
      downloaded: false,
      unavailable: true,
    });
    expect(
      runtimeConnectionModels(instance, undefined, status(true, true).models!),
    ).toMatchObject({ downloaded: false, primary: { downloaded: false } });
  });

  it("shows an explicit download, then cancellation and completion without changing selections", () => {
    const live = status(true, false);
    live.operation = {
      id: 3,
      kind: "download",
      model: "tts",
      outcome: "running",
      error: "",
    };
    expect(runtimeConnectionModels(instance, live)).toMatchObject({
      downloaded: false,
      primary: { downloading: false },
      speech: { downloading: true },
    });
    live.operation.outcome = "cancelled";
    expect(runtimeConnectionModels(instance, live).speech).toMatchObject({
      downloading: false,
      missing: true,
    });
    live.operation.outcome = "succeeded";
    live.models![1].installed = true;
    expect(runtimeConnectionModels(instance, live).downloaded).toBe(true);
    expect(instance).toMatchObject({ model: "asr", speechModel: "tts" });
  });

  it("does not confuse an unrelated model download with the saved selections", () => {
    const live = status(true, true);
    live.operation = {
      id: 3,
      kind: "download",
      model: "different-model",
      outcome: "running",
      error: "",
    };
    expect(runtimeConnectionModels(instance, live)).toMatchObject({
      downloaded: true,
      primary: { downloading: false },
      speech: { downloading: false },
    });
    expect(
      runtimeConnectionModels(instance, {
        ...live,
        models: [model("asr", true)],
      }).speech?.unavailable,
    ).toBe(true);
  });

  it.each([false, true])(
    "shows what the model helpers report in the server list (sidebar=%s)",
    (sidebar) => {
      const select = vi.fn();
      const live = status(true, false);
      const before = structuredClone(live);
      const html = render(ConnectionList, {
        props: {
          // An alias somebody saved; built-in ones have their own page.
          catalog: {
            entries: [{ ...connection, builtIn: false }],
            selected: {},
          },
          instances: [{ instance, status: live, activeModel: "" }],
          pendingFor: () => "",
          errorFor: () => "",
          onSelect: select,
          onAdd: vi.fn(),
          sidebar,
        },
      }).body;
      expect(html).toContain(runtimePresentation(live).label);
      expect(html).toContain(runtimeConnectionModels(instance, live).summary);
      expect(live).toEqual(before);
      expect(select).not.toHaveBeenCalled();
    },
  );
});
