import { describe, expect, it } from "vitest";
import {
  runtimePresentation,
  modelSize,
  catalogGroups,
  runtimeModelFor,
  runtimeModelRemoval,
  runtimeModelSelection,
  runtimeModelsDownloaded,
} from "./managedRuntime";
import {
  ProviderID,
  type Instance,
  type Model,
  type Status,
} from "$bindings/managedruntime";
import { Role, ID as CompatibilityID } from "$bindings/compatibility";
import { ID } from "$bindings/modelprofile";
import { settings } from "$lib/stores/session-fixtures";

it("selects and checks both task models without replacing the other task's selection", () => {
  const instance: Instance = {
    id: "nemo",
    name: "NeMo",
    provider: ProviderID.NeMoSpeechCPP,
    model: "asr",
    speechModel: "",
    autoStart: false,
  };
  const speech: Model = {
    id: "magpie-tts",
    name: "Magpie",
    description: "Speech synthesis",
    sizeBytes: 1,
    installed: true,
    recommended: false,
    updateAvailable: false,
    requiresUpdate: false,
    realtime: false,
    profile: ID.MagpieTTS,
    contracts: [
      {
        role: Role.Speech,
        compatibilityProfile: CompatibilityID.NeMoSpeechV1,
        modelProfile: ID.MagpieTTS,
        behavior: settings.modelProfiles.speech![0],
      },
    ],
  };
  const asr: Model = { ...speech, id: "asr", contracts: [] };
  const selected = runtimeModelSelection(instance, speech);
  expect(selected).toMatchObject({ model: "asr", speechModel: "magpie-tts" });
  expect(
    runtimeModelSelection(selected, { ...asr, id: "other-asr" }),
  ).toMatchObject({ model: "other-asr", speechModel: "magpie-tts" });
  expect(runtimeModelsDownloaded(selected, [asr, speech])).toBe(true);
  expect(
    runtimeModelsDownloaded(selected, [asr, { ...speech, installed: false }]),
  ).toBe(false);
  expect(runtimeModelsDownloaded(instance, [asr])).toBe(true);
  expect(runtimeModelsDownloaded({ ...instance, model: "" }, [asr])).toBe(
    false,
  );
});
it("runs a cleanup model beside a transcription model, whichever comes first", () => {
  const model = (id: string, role: Role): Model => ({
    id,
    name: id,
    description: "",
    sizeBytes: 1,
    installed: true,
    recommended: false,
    updateAvailable: false,
    requiresUpdate: false,
    realtime: false,
    profile: ID.Generic,
    contracts: [
      {
        role,
        compatibilityProfile: CompatibilityID.LlamaCPP,
        modelProfile: ID.Generic,
        behavior: settings.modelProfiles.speech![0],
      },
    ],
  });
  const cleanup = model("s1-mini", Role.PostProcessing);
  const asr = model("qwen", Role.Transcription);
  const live = model("voxtral", Role.Realtime);
  const models = [cleanup, asr, live];
  const empty: Instance = {
    id: "llama",
    name: "llama.cpp",
    provider: ProviderID.LlamaCPP,
    model: "",
    autoStart: false,
  };
  const choose = (instance: Instance, next: Model) =>
    runtimeModelSelection(instance, next, models);
  const cleanupOnly = choose(empty, cleanup);
  expect(cleanupOnly).toMatchObject({ model: "s1-mini", cleanupModel: "" });
  expect(runtimeModelRemoval(cleanupOnly, "s1-mini")).toBeNull();

  const both = choose(cleanupOnly, asr);
  expect(both).toMatchObject({ model: "qwen", cleanupModel: "s1-mini" });
  expect(choose(choose(empty, asr), cleanup)).toEqual(both);
  expect(choose(both, live)).toMatchObject({
    model: "voxtral",
    cleanupModel: "s1-mini",
  });
  expect(choose(both, cleanup)).toBe(both);
  expect(runtimeModelFor(both, Role.PostProcessing)).toBe("s1-mini");
  expect(runtimeModelFor(both, Role.Transcription)).toBe("qwen");
  expect(runtimeModelFor(cleanupOnly, Role.PostProcessing)).toBe("s1-mini");

  expect(runtimeModelRemoval(both, "s1-mini")).toMatchObject({
    model: "qwen",
    cleanupModel: "",
  });
  expect(runtimeModelRemoval(both, "qwen")).toMatchObject({
    model: "s1-mini",
    cleanupModel: "",
  });
});
const status: Status = {
  acquisition: { phase: "", bytes: 0, totalBytes: 0 },
  operation: { id: 0, kind: "", model: "", outcome: "", error: "" },
  supported: true,
  state: "not_installed",
  enabled: false,
  selectedModel: "nemotron-3.5",
  realtime: true,
  backend: "",
  version: "",
  progress: -1,
  updateAvailable: false,
  phase: "",
  error: "",
  models: [],
};
describe("local runtime presentation", () => {
  it("does not report readiness from initial inspection unless autostart actually reaches running", () => {
    const inspecting = {
      ...status,
      state: "installed",
      backend: "cpu",
      phase: "startup",
      operation: {
        id: 1,
        kind: "startup",
        model: "",
        outcome: "running",
        error: "",
      },
    };
    expect(runtimePresentation(inspecting)).toMatchObject({
      busy: true,
      ready: false,
      completion: "",
    });
    const inspected = {
      ...inspecting,
      phase: "",
      operation: { ...inspecting.operation, outcome: "succeeded" },
    };
    expect(runtimePresentation(inspected)).toMatchObject({
      busy: false,
      ready: false,
      completion: "",
    });
    expect(
      runtimePresentation({ ...inspecting, state: "starting" }),
    ).toMatchObject({
      busy: true,
      ready: false,
      completion: "",
    });
    const running = runtimePresentation({ ...inspected, state: "running" });
    expect(running).toMatchObject({ busy: false, ready: true });
    expect(running.completion).not.toBe("");
  });
  it("describes binding admission without reusing an old outcome, progress, or optimistic readiness", () => {
    const completed = {
      ...status,
      state: "installed",
      backend: "cpu",
      progress: 1,
      operation: {
        id: 1,
        kind: "download",
        model: "old-model",
        outcome: "succeeded",
        error: "",
      },
    };
    expect(runtimePresentation(completed, 1000, "Start")).toMatchObject({
      busy: true,
      startup: "",
      ready: false,
      completion: "",
      operationModel: "",
      transferred: "",
      percent: null,
    });
    expect(
      runtimePresentation({ ...completed, state: "running" }, 1000, "Stop"),
    ).toMatchObject({
      busy: true,
      completion: "",
      percent: null,
    });
    expect(
      runtimePresentation({ ...completed, state: "running" }, 1000, "Restart"),
    ).toMatchObject({
      busy: true,
      completion: "",
    });
  });
  it("replaces a pending request with the backend stage, and drops that stage while cancelling", () => {
    const starting = {
      ...status,
      state: "starting",
      phase: "start",
      operation: {
        id: 2,
        kind: "start",
        model: "",
        outcome: "running",
        error: "",
      },
      startupProgress: { phase: "warming_up", startedAt: 1000 },
    };
    const stage = runtimePresentation(starting, 6500, "Start");
    expect(stage).toMatchObject({ percent: null, completion: "" });
    expect(stage.startup).toContain(stage.activity);
    const cancelling = runtimePresentation(starting, 6500, "Cancelling");
    expect(cancelling).toMatchObject({
      busy: true,
      startup: "",
      percent: null,
      completion: "",
    });
    expect(cancelling.activity).not.toBe(stage.activity);
  });
  it("shows native restart stopping and startup stages before its terminal outcome", () => {
    const restarting = {
      ...status,
      state: "stopping",
      phase: "restart",
      operation: {
        id: 3,
        kind: "restart",
        model: "",
        outcome: "running",
        error: "",
      },
    };
    const stopping = runtimePresentation(restarting, 1000, "Restart");
    expect(stopping).toMatchObject({ busy: true, startup: "" });
    const launching = runtimePresentation(
      {
        ...restarting,
        state: "starting",
        startupProgress: { phase: "launching", startedAt: 1000 },
      },
      1500,
    );
    expect(launching).toMatchObject({ busy: true, ready: false });
    expect(launching.startup).not.toBe("");
    expect(launching.activity).not.toBe(stopping.activity);
    const restarted = runtimePresentation({
      ...restarting,
      state: "running",
      phase: "",
      operation: { ...restarting.operation, outcome: "succeeded" },
    });
    expect(restarted).toMatchObject({ busy: false, ready: true });
    expect(restarted.completion).not.toBe("");
  });
  it("exposes backend failure text after work and suppresses the stale error during retry admission", () => {
    const failed = {
      ...status,
      state: "error",
      operation: {
        id: 4,
        kind: "start",
        model: "",
        outcome: "failed",
        error: "Selected model could not start.",
      },
    };
    expect(runtimePresentation(failed)).toMatchObject({
      tone: "danger",
      error: "Selected model could not start.",
      completion: "Selected model could not start.",
    });
    expect(runtimePresentation(failed, 1000, "Start")).toMatchObject({
      busy: true,
      error: "",
      completion: "",
      ready: false,
    });
  });
  it("reports elapsed time for the current startup stage, never a percentage", () => {
    const starting = {
      ...status,
      state: "starting",
      progress: 0.5,
      startupProgress: { phase: "warming_up", startedAt: 1000 },
    };
    const warming = runtimePresentation(starting, 6500);
    expect(warming.percent).toBeNull();
    expect(warming.startup).toMatch(/\b5s\b/);
    const launching = runtimePresentation(
      {
        ...starting,
        startupProgress: { phase: "launching", startedAt: 6000 },
      },
      6500,
    );
    expect(launching.startup).toMatch(/\b0s\b/);
    expect(launching.activity).not.toBe(warming.activity);
  });
  it("tracks transferred bytes without treating a full transfer as verified success", () => {
    const downloading = {
      ...status,
      state: "installing",
      phase: "download",
      operation: {
        id: 1,
        kind: "download",
        model: "nemotron-3.5",
        outcome: "running",
        error: "",
      },
      acquisition: {
        phase: "downloading",
        bytes: 250_000_000,
        totalBytes: 1_000_000_000,
      },
    };
    expect(runtimePresentation(downloading)).toMatchObject({
      percent: 25,
      completion: "",
    });
    expect(
      runtimePresentation({
        ...downloading,
        acquisition: { ...downloading.acquisition, bytes: 750_000_000 },
      }).percent,
    ).toBe(75);
    const verifying = {
      ...downloading,
      acquisition: {
        ...downloading.acquisition,
        phase: "verifying",
        bytes: 1_000_000_000,
      },
    };
    expect(runtimePresentation(verifying)).toMatchObject({
      percent: null,
      completion: "",
    });
    expect(
      runtimePresentation({
        ...verifying,
        phase: "",
        state: "installed",
        operation: { ...verifying.operation, outcome: "succeeded" },
      }).completion,
    ).not.toBe("");
    for (const outcome of ["cancelled", "failed"]) {
      expect(
        runtimePresentation({
          ...verifying,
          operation: { ...verifying.operation, outcome },
        }).completion,
      ).not.toBe(
        runtimePresentation({
          ...verifying,
          operation: { ...verifying.operation, outcome: "succeeded" },
        }).completion,
      );
    }
  });
  it("does not count a failed download as installed just because the release version is known", () => {
    expect(
      runtimePresentation({ ...status, state: "error", version: "v0.1.0" }),
    ).toMatchObject({ installed: false, step: 0, ready: false });
    expect(
      runtimePresentation({
        ...status,
        state: "error",
        version: "v0.1.0",
        backend: "cuda",
      }),
    ).toMatchObject({ installed: true, step: 1, ready: false });
  });
  it("distinguishes not installed, starting, running and unsupported without optimistic readiness", () => {
    expect(runtimePresentation(status)).toMatchObject({
      installed: false,
      ready: false,
      step: 0,
    });
    expect(
      runtimePresentation({ ...status, state: "starting", enabled: true }),
    ).toMatchObject({ busy: true, ready: false, step: 2 });
    expect(
      runtimePresentation({ ...status, state: "running", enabled: false }),
    ).toMatchObject({ busy: false, ready: true, step: 3 });
    expect(
      runtimePresentation({
        ...status,
        state: "running",
        enabled: true,
        supported: false,
      }),
    ).toMatchObject({ tone: "warning", ready: false });
  });
  it("shows indeterminate progress and unknown sizes honestly", () => {
    expect(
      runtimePresentation({ ...status, state: "installing", progress: -1 })
        .percent,
    ).toBeNull();
    expect(
      runtimePresentation({ ...status, state: "installing", progress: 0.42 })
        .percent,
    ).toBe(42);
    expect(modelSize(0)).not.toMatch(/\d/);
    expect(modelSize(1_500_000_000)).toBe("1.5 GB");
  });
  it("groups downloaded and available models, with recommendations first without mutating the catalog", () => {
    const models = [
      {
        id: "b",
        name: "B",
        contracts: [],
        description: "",
        sizeBytes: 0,
        installed: false,
        recommended: false,
        updateAvailable: false,
        requiresUpdate: false,
        realtime: false,
        profile: "generic",
      },
      {
        id: "n",
        name: "Nemotron 3.5",
        contracts: [],
        description: "",
        sizeBytes: 0,
        installed: false,
        recommended: true,
        updateAvailable: false,
        requiresUpdate: false,
        realtime: true,
        profile: "nemotron",
      },
      {
        id: "a",
        name: "A",
        contracts: [],
        description: "",
        sizeBytes: 0,
        installed: true,
        recommended: false,
        updateAvailable: false,
        requiresUpdate: false,
        realtime: false,
        profile: "generic",
      },
    ];
    expect(catalogGroups(models).map((g) => g.models.map((m) => m.id))).toEqual(
      [["a"], ["n", "b"]],
    );
    expect(models.map((m) => m.id)).toEqual(["b", "n", "a"]);
  });
});

describe("runtime visual state", () => {
  it.each([
    ["not_installed", "neutral", false],
    ["installed", "neutral", false],
    ["stopped", "neutral", false],
    ["running", "success", false],
    ["starting", "accent", true],
    ["stopping", "accent", true],
    ["installing", "accent", true],
    ["error", "danger", false],
  ])("presents %s consistently", (state, tone, busy) => {
    expect(runtimePresentation({ ...status, state })).toMatchObject({
      tone,
      busy,
    });
  });
  it("shows pending work over old lifecycle outcomes without changing readiness", () => {
    expect(
      runtimePresentation({ ...status, state: "running" }, 0, "Stop"),
    ).toMatchObject({ tone: "accent", busy: true, ready: true });
    expect(
      runtimePresentation(
        { ...status, state: "error", error: "Previous failure" },
        0,
        "Start",
      ),
    ).toMatchObject({ tone: "accent", busy: true, error: "", ready: false });
  });
  it("distinguishes operation failure from process readiness and unsupported hosts", () => {
    const failed = {
      ...status,
      state: "running",
      operation: {
        id: 5,
        kind: "download",
        model: "",
        outcome: "failed",
        error: "Download failed",
      },
    };
    expect(runtimePresentation(failed)).toMatchObject({
      tone: "danger",
      busy: false,
      ready: true,
    });
    expect(
      runtimePresentation({ ...status, supported: false, state: "running" }),
    ).toMatchObject({ tone: "warning", ready: false });
    expect(runtimePresentation(undefined)).toMatchObject({
      tone: "neutral",
      ready: false,
      busy: false,
    });
  });
});
