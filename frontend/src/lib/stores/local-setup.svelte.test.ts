import { liveDictationPatch } from "$lib/utils/liveDictation";
import { describe, expect, it, vi } from "vitest";
import {
  ProviderID,
  type InstanceStatus,
  type Model,
  type Operation,
  type ProviderDescriptor,
} from "$bindings/managedruntime";
import { ID as CompatibilityID, Role } from "$bindings/compatibility";
import { ID, type Profile } from "$bindings/modelprofile";
import { Purpose, type Change } from "$bindings/savedconnection";
import type { SettingsDTO } from "$bindings/settings";
import { settings } from "./session-fixtures";
import {
  ManagedRuntimeState,
  type ManagedRuntimeService,
} from "./managed-runtime.svelte";
import { LocalSetup } from "./local-setup.svelte";
import {
  runtimeModelFor,
  runtimeModelRemoval,
  supportsSpeakerLabels,
} from "$lib/utils/managedRuntime";
import {
  localSetupOptions,
  localSetupPlan,
  localUpdatePlan,
  modelsInUse,
  modelTask,
  servesTask,
} from "$lib/utils/localSetupPlan";

const behavior: Profile = {
  id: ID.Generic,
  name: "Transcription",
  description: "",
  reasoningOffRequired: false,
  capabilities: {
    fileDiarization: false,
    nemoTranscriptionControls: false,
    realtime: false,
    serverLoadedModel: false,
    vllmTranscriptionEvents: false,
    cleanupOutputLimit: false,
    cleanupDisableReasoning: false,
    fileStreaming: false,
    typedTranscriptionEvents: false,
    legacyTranscriptionSegments: false,
    languageHint: false,
    voiceDiscovery: false,
    speechInstructions: false,
    speechLanguage: false,
    speechSpeed: false,
    transcriptionPrompt: false,
    transcriptionHotwords: false,
    transcriptionTemperature: false,
  },
};
const model = (id: string, extra: Partial<Model> = {}): Model => ({
  id,
  name: id,
  description: "",
  sizeBytes: 100_000_000,
  installed: false,
  recommended: id === "base",
  updateAvailable: false,
  requiresUpdate: false,
  realtime: false,
  profile: ID.Generic,
  contracts: [
    {
      role: Role.Transcription,
      compatibilityProfile: CompatibilityID.WhisperCPP,
      modelProfile: ID.Generic,
      behavior,
    },
  ],
  ...extra,
});
const provider: ProviderDescriptor = {
  id: ProviderID.WhisperCPP,
  name: "whisper.cpp",
  version: "1",
  supported: true,
  backends: ["cpu"],
  models: [
    model("base"),
    model("large-v3-turbo", { realtime: true }),
    model("live-only", {
      realtime: true,
      contracts: [
        {
          role: Role.Realtime,
          compatibilityProfile: CompatibilityID.LlamaCPP,
          modelProfile: ID.VoxtralRealtime,
          behavior,
        },
      ],
    }),
  ],
};

/** A runtime that behaves like the real one: each request finishes later. */
function computer(failing = "", engine = provider) {
  const calls: string[] = [];
  let row: InstanceStatus | undefined;
  let operation = 0;
  let held: { kind: string; started: () => void } | undefined;
  let leftover = false;
  let refreshAfterDownload = false;
  const publish = () => state.applyStatus(structuredClone(row!));
  let cancelWork: (() => void) | undefined;
  function work(kind: string, finish: () => void, model = "") {
    const done = Promise.withResolvers<Operation>();
    calls.push(kind);
    const status = row!.status;
    status.phase = kind;
    status.operation = {
      id: ++operation,
      kind,
      model,
      outcome: "running",
      error: "",
    };
    const accepted = status.operation;
    cancelWork = () => {
      status.phase = "";
      accepted.outcome = "cancelled";
      publish();
      done.resolve({ ...accepted });
    };
    publish();
    if (held?.kind === kind) {
      held.started();
      held = undefined;
      return done.promise;
    }
    setTimeout(() => {
      if (accepted.outcome !== "running") return;
      status.phase = "";
      const failed = failing === kind;
      status.operation.outcome = failed ? "failed" : "succeeded";
      status.operation.error = failed ? `${kind} failed` : "";
      if (!failed) finish();
      if (kind === "download" && refreshAfterDownload) {
        status.operation = {
          id: ++operation,
          kind: "catalog",
          model: "",
          outcome: "succeeded",
          error: "",
        };
      }
      publish();
      done.resolve({ ...accepted });
    });
    return done.promise;
  }
  const service: ManagedRuntimeService = {
    GetProviders: async () => [engine],
    GetInstances: async () => (row ? [structuredClone(row)] : []),
    GetBinaryOptions: async ({ provider }) => ({
      provider,
      os: "windows",
      architecture: "amd64",
      supported: true,
      recommendedBackend: "cpu",
      reason: "",
      options: [],
    }),
    SetInstance: async (instance) => {
      calls.push(`save ${instance.model}`);
      row = {
        instance,
        activeModel: "",
        status: {
          acquisition: { phase: "", bytes: 0, totalBytes: 0 },
          operation: { id: 0, kind: "", model: "", outcome: "", error: "" },
          supported: true,
          state: "not_installed",
          enabled: true,
          realtime: false,
          backend: "",
          version: "1",
          progress: -1,
          updateAvailable: false,
          phase: "",
          error: "",
          models: structuredClone(engine.models),
          ...row?.status,
          selectedModel: instance.model,
          selectedDiarizationModel: instance.diarizationModel,
        },
      };
      if (!leftover) return;
      leftover = false;
      row.status.backend = "cpu";
      row.status.models!.find((entry) => entry.id === "base")!.installed = true;
      row.status.state = instance.autoStart ? "running" : "installed";
    },
    InstallBackend: async ({ backend }) =>
      work("install", () => {
        row!.status.backend = backend;
        row!.status.state = "installed";
        row!.status.updateAvailable = false;
      }),
    Install: async () =>
      work("install", () => {
        row!.status.state = "installed";
      }),
    DownloadModel: async ({ model }) =>
      work(
        "download",
        () => {
          const entry = row!.status.models!.find(
            (entry) => entry.id === model,
          )!;
          entry.installed = true;
          entry.updateAvailable = false;
        },
        model,
      ),
    Start: async () =>
      void work("start", () => (row!.status.state = "running")),
    Stop: async () => void work("stop", () => (row!.status.state = "stopped")),
    Cancel: async () => {
      calls.push("cancel");
      cancelWork?.();
    },
    Restart: async () => {},
    Remove: async () => {},
    RemoveModel: async () => {},
    RefreshCatalog: async () => {},
    DeleteInstance: async () => {},
  };
  const state = new ManagedRuntimeState(service);
  return {
    state,
    calls,
    refreshAfterDownload: () => (refreshAfterDownload = true),
    fail: (kind: string) => (failing = kind),
    /** Freehand now ships a newer engine, and newer files for these models. */
    release: (...models: string[]) => {
      row!.status.updateAvailable = true;
      for (const model of row!.status.models!)
        model.updateAvailable = models.includes(model.id);
      publish();
    },
    /** An earlier entry was deleted, but its engine and base model remain. */
    leaveFiles: () => (leftover = true),
    /** Leaves this step running until it is cancelled. */
    hold: (kind: string) => {
      const started = Promise.withResolvers<void>();
      held = { kind, started: started.resolve };
      return started.promise;
    },
  };
}

function workflows(selected: Record<string, string> = {}) {
  const applied = structuredClone(settings) as SettingsDTO;
  applied.voiceTranscription.realtime = false;
  applied.savedConnections = {
    selected: { ...selected } as SettingsDTO["savedConnections"]["selected"],
    entries: [
      {
        id: "builtin",
        name: "whisper.cpp",
        builtIn: true,
        hasCredential: false,
        uses: [Purpose.Voice, Purpose.Transcription],
        details: {
          ...settings.savedConnections.entries![0]?.details,
          managedInstanceID: provider.id,
        } as never,
      },
    ],
  };
  const changeConnection = vi.fn(async (change: Change) => {
    applied.savedConnections.selected![change.purpose!] = change.id!;
    return true;
  });
  const updateQuickSettings = vi.fn(async () => true);
  return { applied, changeConnection, updateQuickSettings };
}

async function prepare(
  modelID = "base",
  selected: Record<string, string> = {},
  failing = "",
) {
  const app = computer(failing);
  const { state } = app;
  await state.load();
  const editor = workflows(selected);
  const setup = new LocalSetup(state, editor);
  await setup.checkComputer();
  const plan = () =>
    localSetupPlan(
      { provider, model: provider.models!.find((m) => m.id === modelID)! },
      state.instances,
      setup.optionsFor(provider),
      { task: "voice" },
    );
  return { ...app, editor, setup, plan };
}

describe("one-click local setup", () => {
  it("installs, downloads, starts and selects for both speech-to-text workflows", async () => {
    const { calls, editor, setup, plan } = await prepare();
    expect(plan().totalBytes).toBe(100_000_000);
    expect(await setup.run(plan())).toBe(true);
    expect(calls).toEqual(["save base", "install", "download", "start"]);
    expect(editor.applied.savedConnections.selected).toEqual({
      voice: "builtin",
      stt: "builtin",
    });
    expect(setup.phase).toBe("idle");
  });

  it("reuses an engine and model left behind by a deleted entry", async () => {
    const { calls, editor, setup, plan, leaveFiles } = await prepare();
    leaveFiles();
    expect(await setup.run(plan())).toBe(true);
    expect(calls).toEqual(["save base", "stop", "start"]);
    expect(editor.applied.savedConnections.selected?.voice).toBe("builtin");
  });

  it("downloads only what a deleted entry did not leave behind", async () => {
    const { calls, setup, plan, leaveFiles } = await prepare("large-v3-turbo");
    leaveFiles();
    expect(await setup.run(plan())).toBe(true);
    expect(calls).toEqual(["save large-v3-turbo", "stop", "download", "start"]);
  });

  it("leaves another workflow's own server alone", async () => {
    const { editor, setup, plan } = await prepare("base", { stt: "remote" });
    await setup.run(plan());
    expect(editor.applied.savedConnections.selected).toEqual({
      voice: "builtin",
      stt: "remote",
    });
  });

  it("turns on live text only for a model that supports it", async () => {
    const plain = await prepare();
    await plain.setup.run(plain.plan());
    expect(plain.editor.updateQuickSettings).not.toHaveBeenCalled();
    const live = await prepare("large-v3-turbo");
    await live.setup.run(live.plan());
    expect(live.editor.updateQuickSettings).toHaveBeenCalledWith(
      liveDictationPatch(true),
      "voice-transcription",
    );
  });

  it("keeps the typing choice of someone who already uses live text", async () => {
    const { editor, setup, plan } = await prepare("large-v3-turbo");
    editor.applied.voiceTranscription.realtime = true;
    editor.applied.liveInsert = false;
    await setup.run(plan());
    expect(editor.updateQuickSettings).not.toHaveBeenCalled();
  });

  it("stops at a failed step, says why, and carries on without repeating work", async () => {
    const { calls, editor, setup, plan } = await prepare("base", {}, "start");
    expect(await setup.run(plan())).toBe(false);
    expect(setup.phase).toBe("failed");
    expect(setup.error).toBe("start failed");
    expect(editor.changeConnection).not.toHaveBeenCalled();
    calls.length = 0;
    const next = plan();
    expect(next).toMatchObject({ installEngine: false, downloads: [] });
    await setup.run(next);
    expect(calls).toEqual(["start"]);
  });

  it("stops after a failed download even if a later catalog refresh succeeded", async () => {
    const app = await prepare("base", {}, "download");
    app.refreshAfterDownload();
    expect(await app.setup.run(app.plan())).toBe(false);
    expect(app.state.instances[0].status.operation.kind).toBe("catalog");
    expect(app.calls).not.toContain("start");
    expect(app.editor.changeConnection).not.toHaveBeenCalled();
    expect(app.setup.error).not.toBe("");
  });

  it("replaces a running model by stopping first", async () => {
    const { state, calls, setup, plan } = await prepare();
    await setup.run(plan());
    calls.length = 0;
    const next = localSetupPlan(
      { provider, model: provider.models![1] },
      state.instances,
      null,
    );
    expect(next).toMatchObject({ stopFirst: true, start: true });
    await setup.run(next);
    expect(calls).toEqual(["stop", "save large-v3-turbo", "download", "start"]);
  });

  it.each(["fails", "is cancelled"])(
    "puts the earlier model back when adding another %s",
    async (ending) => {
      const { state, calls, setup, plan, fail, hold } = await prepare();
      await setup.run(plan());
      calls.length = 0;
      if (ending === "fails") fail("download");
      const started = ending === "fails" ? null : hold("download");
      const running = setup.run(
        localSetupPlan(
          { provider, model: provider.models![1] },
          state.instances,
          null,
        ),
      );
      if (started) {
        await started;
        await setup.cancel();
      }
      expect(await running).toBe(false);
      expect(calls.filter((call) => call !== "cancel")).toEqual([
        "stop",
        "save large-v3-turbo",
        "download",
        "save base",
        "start",
      ]);
      expect(state.instances[0].status.state).toBe("running");
      expect(setup.phase).toBe(ending === "fails" ? "failed" : "idle");
      expect(setup.stopping).toBe(false);
    },
  );

  it.each(["setup", "home"])(
    "cancels the running install from %s and selects nothing afterwards",
    async (origin) => {
      const { state, calls, editor, setup, plan, hold } = await prepare();
      const started = hold("install");
      const running = setup.run(plan());
      await started;
      if (origin === "setup") await setup.cancel();
      else await state.cancel(setup.instanceID);
      expect(await running).toBe(false);
      expect(calls).not.toContain("download");
      expect(editor.changeConnection).not.toHaveBeenCalled();
      expect(setup.phase).toBe(origin === "setup" ? "idle" : "failed");
      expect(state.isBusy(provider.id)).toBe(false);
    },
  );
});

describe("optional speaker labels", () => {
  const recognition = model("nemotron-3.5", {
    contracts: [
      {
        role: Role.Transcription,
        compatibilityProfile: CompatibilityID.NeMoSpeechV1,
        modelProfile: ID.Nemotron35,
        behavior: {
          ...behavior,
          id: ID.Nemotron35,
          capabilities: { ...behavior.capabilities, fileDiarization: true },
        },
      },
    ],
  });
  const diarizer = (id: string, profile: ID, extra: Partial<Model> = {}) =>
    model(id, {
      ...extra,
      contracts: [
        {
          role: Role.Diarization,
          compatibilityProfile: CompatibilityID.NeMoSpeechV1,
          modelProfile: profile,
          behavior: { ...behavior, id: profile },
        },
      ],
    });
  const speakers = diarizer("sortformer", ID.Sortformer);
  const preferred = diarizer(
    "nemotron-3-diarization",
    ID.Nemotron3Diarization,
    {
      recommended: true,
      sizeBytes: 107_012_128,
    },
  );
  const engine: ProviderDescriptor = {
    ...provider,
    id: ProviderID.NeMoSpeechCPP,
    models: [preferred, speakers, recognition],
  };
  async function installed() {
    const app = computer("", engine);
    await app.state.load();
    const editor = workflows({ stt: "remote" });
    const setup = new LocalSetup(app.state, editor);
    const plan = (target: Model) =>
      localSetupPlan(
        { provider: engine, model: target },
        app.state.instances,
        null,
        { backend: "cpu", autoStart: false },
      );
    expect(plan(recognition).downloads).toEqual([recognition]);
    expect(await setup.run(plan(recognition))).toBe(true);
    app.calls.length = 0;
    return { ...app, plan, editor, setup };
  }

  it("adds a companion to the running engine without taking over a task", async () => {
    const { editor, state, calls, plan, setup } = await installed();
    expect(
      localSetupOptions([engine], "file").map((item) => item.model.id),
    ).toEqual([recognition.id]);
    expect(supportsSpeakerLabels(recognition)).toBe(true);
    expect(supportsSpeakerLabels(speakers)).toBe(false);
    expect(supportsSpeakerLabels(model(recognition.id))).toBe(false);
    const add = plan(speakers);
    expect(add).toMatchObject({
      stopFirst: true,
      model: recognition.id,
      downloads: [speakers],
      task: null,
    });
    expect(await setup.run(add)).toBe(true);
    expect(calls).toEqual(["stop", "save nemotron-3.5", "download", "start"]);
    expect(editor.changeConnection).not.toHaveBeenCalled();
    expect(editor.updateQuickSettings).not.toHaveBeenCalled();
    const saved = state.instances[0].instance;
    expect(runtimeModelFor(saved, Role.Diarization)).toBe(speakers.id);
    expect(runtimeModelFor(saved, Role.Transcription)).toBe(recognition.id);
    expect(plan(recognition)).toMatchObject({
      diarizationModel: speakers.id,
      downloads: [],
      stopFirst: false,
    });
    const withSpeech = { ...saved, speechModel: "magpie-tts" };
    expect(runtimeModelRemoval(withSpeech, speakers.id)).toEqual({
      ...withSpeech,
      diarizationModel: "",
    });
  });

  it("never offers a recommended speaker model as a task or as transcription", () => {
    for (const task of ["voice", "file", "cleanup", "speech"] as const)
      expect(
        localSetupOptions([engine], task).map((item) => item.model.id),
      ).not.toContain(preferred.id);
    const voice = model("magpie-tts", {
      contracts: [
        {
          role: Role.Speech,
          compatibilityProfile: CompatibilityID.NeMoSpeechV1,
          modelProfile: ID.MagpieTTS,
          behavior,
        },
      ],
    });
    const plan = localSetupPlan(
      {
        provider: { ...engine, models: [preferred, voice, recognition] },
        model: voice,
      },
      [],
      null,
    );
    expect(plan).toMatchObject({
      model: recognition.id,
      speechModel: voice.id,
      diarizationModel: "",
    });
  });

  it("switches one speaker model for the other and downloads only the new one", async () => {
    const { calls, state, plan, setup } = await installed();
    expect(await setup.run(plan(speakers))).toBe(true);
    const before = state.instances[0].instance;
    calls.length = 0;
    const change = plan(preferred);
    expect(change).toMatchObject({
      model: recognition.id,
      diarizationModel: preferred.id,
      downloads: [preferred],
      totalBytes: preferred.sizeBytes,
      stopFirst: true,
      task: null,
    });
    expect(await setup.run(change)).toBe(true);
    expect(calls).toEqual(["stop", "save nemotron-3.5", "download", "start"]);
    expect(state.instances[0].instance).toEqual({
      ...before,
      diarizationModel: preferred.id,
    });
    // The replaced files stay, so going back needs no download.
    expect(plan(speakers)).toMatchObject({ downloads: [], stopFirst: true });
  });

  it.each(["download", "cancel"])(
    "returns to the earlier speaker model after a %s stops the switch",
    async (reason) => {
      const { calls, state, plan, setup, fail, hold } = await installed();
      expect(await setup.run(plan(speakers))).toBe(true);
      const before = state.instances[0].instance;
      calls.length = 0;
      if (reason === "download") {
        fail("download");
        expect(await setup.run(plan(preferred))).toBe(false);
      } else {
        const started = hold("download");
        const running = setup.run(plan(preferred));
        await started;
        await setup.cancel();
        expect(await running).toBe(false);
      }
      expect(state.instances[0].instance).toEqual(before);
      expect(state.instances[0].status.state).toBe("running");
      expect(calls.at(-1)).toBe("start");
    },
  );

  it.each(["running", "stopped"])(
    "restores a %s engine when the companion download fails",
    async (previous) => {
      const { calls, state, plan, setup, fail } = await installed();
      if (previous === "stopped") {
        await state.run(engine.id, "Stop");
        await state.settled(engine.id);
        calls.length = 0;
      }
      fail("download");
      expect(await setup.run(plan(speakers))).toBe(false);
      expect(calls).toContain("download");
      expect(state.instances[0].status.state).toBe(previous);
      expect(state.instances[0].instance.diarizationModel).toBeFalsy();
      expect(state.instances[0].instance.model).toBe(recognition.id);
      expect(calls.includes("start")).toBe(previous === "running");
    },
  );
});

describe("a model that only transcribes while you speak", () => {
  const live = provider.models!.find((entry) => entry.id === "live-only")!;
  const usingBase = async () => {
    const app = await prepare();
    await app.setup.run(app.plan());
    app.calls.length = 0;
    return app;
  };
  const livePlan = (state: ManagedRuntimeState) =>
    localSetupPlan({ provider, model: live }, state.instances, null, {
      task: "voice",
    });

  it("is offered for dictation but not for audio files", () => {
    expect(servesTask(live, "voice")).toBe(true);
    expect(servesTask(live, "file")).toBe(false);
    expect(modelTask(live, "file")).toBe("voice");
    const selection = {
      id: provider.id,
      name: "",
      provider: provider.id,
      model: live.id,
      autoStart: false,
    };
    expect(modelsInUse(provider, selection, ["voice"])).toEqual([live.id]);
    expect(modelsInUse(provider, selection, ["file"])).toEqual([]);
  });

  it("is not selected for audio files", async () => {
    const { setup, editor, state } = await prepare();
    expect(await setup.run(livePlan(state))).toBe(true);
    expect(editor.applied.savedConnections.selected).toEqual({
      voice: "builtin",
    });
  });

  it("frees audio files from the engine first, and gives them back on failure", async () => {
    const done = await usingBase();
    expect(await done.setup.run(livePlan(done.state))).toBe(true);
    expect(done.editor.applied.savedConnections.selected!.stt).toBe("");

    const failed = await usingBase();
    failed.fail("download");
    expect(await failed.setup.run(livePlan(failed.state))).toBe(false);
    expect(failed.editor.applied.savedConnections.selected!.stt).toBe(
      "builtin",
    );
    expect(failed.state.instances[0].instance.model).toBe("base");
  });
});

describe("updating a local engine", () => {
  const updatePlan = (state: ManagedRuntimeState) =>
    localUpdatePlan(provider, state.instances[0], null);
  async function installed() {
    const app = await prepare();
    await app.setup.run(app.plan());
    app.calls.length = 0;
    return app;
  }

  it("has nothing to offer before installing or when everything is current", async () => {
    const { state } = await installed();
    expect(localUpdatePlan(provider, undefined, null)).toBeNull();
    expect(updatePlan(state)).toBeNull();
  });

  it("replaces the engine and older models, then runs what ran before", async () => {
    const { state, calls, editor, setup, release } = await installed();
    release("base");
    editor.changeConnection.mockClear();
    expect(await setup.run(updatePlan(state)!)).toBe(true);
    expect(calls).toEqual(["stop", "install", "download", "start"]);
    expect(editor.changeConnection).not.toHaveBeenCalled();
    expect(updatePlan(state)).toBeNull();
  });

  it("leaves a stopped engine stopped", async () => {
    const { state, calls, setup, release } = await installed();
    await state.run(provider.id, "Stop");
    await state.settled(provider.id);
    calls.length = 0;
    release();
    await setup.run(updatePlan(state)!);
    expect(calls).toEqual(["install"]);
  });

  it("starts the earlier engine again when the update fails", async () => {
    const { state, calls, setup, fail, release } = await installed();
    release();
    fail("install");
    expect(await setup.run(updatePlan(state)!)).toBe(false);
    expect(calls).toEqual(["stop", "install", "start"]);
    expect(updatePlan(state)).not.toBeNull();
  });

  it.each([
    [
      "comes first for a new model that needs it",
      true,
      ["stop", "save large-v3-turbo", "install", "download", "start"],
    ],
    [
      "is left out for a new model that works without it",
      false,
      ["stop", "save large-v3-turbo", "download", "start"],
    ],
  ])("%s", async (_, requiresUpdate, steps) => {
    const { state, calls, setup, plan, release } = await installed();
    release();
    for (const model of state.instances[0].status.models!)
      model.requiresUpdate = requiresUpdate;
    expect(plan()).toMatchObject({ installEngine: false, stopFirst: false });
    await setup.run(
      localSetupPlan(
        { provider, model: provider.models![1] },
        state.instances,
        null,
      ),
    );
    expect(calls).toEqual(steps);
  });
});

describe("local model choices", () => {
  it("offers a short list, best first, and nothing this computer cannot run", () => {
    const options = localSetupOptions([provider], "voice");
    expect(options.map((option) => option.model.id)).toEqual([
      "base",
      "large-v3-turbo",
    ]);
    expect(options.map((option) => option.recommended)).toEqual([true, false]);
    expect(
      localSetupOptions([{ ...provider, supported: false }], "voice"),
    ).toEqual([]);
    expect(localSetupOptions([provider], "cleanup")).toEqual([]);
  });

  it("leads with the model already set up, and keeps how it starts", () => {
    const own = {
      ...provider.models![0],
      id: "own-choice",
      recommended: false,
    };
    const extended = { ...provider, models: [...provider.models!, own] };
    const rowFor = (model: string) =>
      ({
        instance: {
          id: provider.id,
          name: provider.name,
          provider: provider.id,
          model,
          autoStart: false,
        },
        status: { state: "installed", backend: "cpu", models: [] },
      }) as unknown as InstanceStatus;
    const row = rowFor(own.id);
    const options = localSetupOptions([extended], "voice", [row]);
    expect(options.map((option) => option.model.id)).toEqual([
      "own-choice",
      "base",
      "large-v3-turbo",
    ]);
    expect(options.map((option) => option.recommended)).toEqual([
      false,
      true,
      false,
    ]);
    expect(localSetupPlan(options[0], [row], null).autoStart).toBe(false);
    expect(localSetupPlan(options[1], [], null).autoStart).toBe(true);
    // One that is already on the list is not repeated.
    expect(
      localSetupOptions([extended], "voice", [rowFor("base")]),
    ).toHaveLength(2);
  });
});
