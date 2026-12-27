import { describe, expect, it, vi } from "vitest";
import {
  ProviderID,
  type InstanceStatus,
  type Model,
  type ProviderDescriptor,
} from "$bindings/managedruntime";
import { ID as CompatibilityID, Role } from "$bindings/compatibility";
import { ID } from "$bindings/modelprofile";
import { Purpose, type Change } from "$bindings/savedconnection";
import type { SettingsDTO } from "$bindings/settings";
import { settings } from "./session-fixtures";
import {
  ManagedRuntimeState,
  type ManagedRuntimeService,
} from "./managed-runtime.svelte";
import { LocalSetup } from "./local-setup.svelte";
import {
  localSetupOptions,
  localSetupPlan,
  localUpdatePlan,
} from "$lib/utils/localSetupPlan";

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
      behavior: settings.modelProfiles.transcription![0],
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
  models: [model("base"), model("large-v3-turbo", { realtime: true })],
};

/** A runtime that behaves like the real one: each request finishes later. */
function computer(failing = "") {
  const calls: string[] = [];
  let row: InstanceStatus | undefined;
  let operation = 0;
  let held = "";
  const publish = () => state.applyStatus(structuredClone(row!));
  function work(kind: string, finish: () => void) {
    calls.push(kind);
    const status = row!.status;
    status.phase = kind;
    status.operation = {
      id: ++operation,
      kind,
      model: "",
      outcome: "running",
      error: "",
    };
    if (held === kind) return;
    setTimeout(() => {
      status.phase = "";
      if (status.operation.outcome !== "running") return;
      const failed = failing === kind;
      status.operation.outcome = failed ? "failed" : "succeeded";
      status.operation.error = failed ? `${kind} failed` : "";
      if (!failed) finish();
      publish();
    });
  }
  const service: ManagedRuntimeService = {
    GetProviders: async () => [provider],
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
          models: structuredClone(provider.models),
          ...row?.status,
          selectedModel: instance.model,
        },
      };
    },
    InstallBackend: async ({ backend }) =>
      work("install", () => {
        row!.status.backend = backend;
        row!.status.state = "installed";
        row!.status.updateAvailable = false;
      }),
    Install: async () => {},
    DownloadModel: async ({ model }) =>
      work("download", () => {
        const entry = row!.status.models!.find((entry) => entry.id === model)!;
        entry.installed = true;
        entry.updateAvailable = false;
      }),
    Start: async () => work("start", () => (row!.status.state = "running")),
    Stop: async () => work("stop", () => (row!.status.state = "stopped")),
    Cancel: async () => {
      calls.push("cancel");
      row!.status.phase = "";
      row!.status.operation.outcome = "cancelled";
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
    fail: (kind: string) => (failing = kind),
    /** Freehand now ships a newer engine, and newer files for these models. */
    release: (...models: string[]) => {
      row!.status.updateAvailable = true;
      for (const model of row!.status.models!)
        model.updateAvailable = models.includes(model.id);
      publish();
    },
    /** Leaves this step running until it is cancelled. */
    hold: (kind: string) => (held = kind),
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
  const { state, calls, fail, hold, release } = computer(failing);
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
  return { state, calls, editor, setup, plan, fail, hold, release };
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
      { liveInsert: true, voiceTranscription: { realtime: true } },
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
      else hold("download");
      const running = setup.run(
        localSetupPlan(
          { provider, model: provider.models![1] },
          state.instances,
          null,
        ),
      );
      if (ending !== "fails") {
        await vi.waitFor(() => expect(calls).toContain("download"));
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

  it("cancels the running step and selects nothing afterwards", async () => {
    const { calls, editor, setup, plan } = await prepare();
    const running = setup.run(plan());
    // Act while the install is still under way.
    while (!calls.includes("install")) await Promise.resolve();
    await setup.cancel();
    expect(await running).toBe(false);
    expect(calls).not.toContain("download");
    expect(editor.changeConnection).not.toHaveBeenCalled();
    expect(setup.phase).toBe("idle");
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
});
