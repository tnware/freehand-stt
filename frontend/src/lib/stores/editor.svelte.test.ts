import { CancellablePromise } from "@wailsio/runtime";
import { describe, expect, it, vi } from "vitest";
import { PostProcessingPreset, type Settings } from "$lib/state";
import type { SessionServices } from "$lib/stores/session.svelte";
import {
  settings,
  idle,
  serviceWithStatus,
  createEditor,
} from "./session-fixtures";

describe("SettingsEditor configuration recovery", () => {
  const invalidSettings: Settings = {
    ...settings,
    configuration: {
      recoveryRequired: true,
      errorKind: "database_corrupt",
      message: "The settings database could not be loaded.",
    },
  };

  it("adopts required recovery and drops everything typed so far", () => {
    const { editor } = createEditor(
      serviceWithStatus(() => CancellablePromise.resolve(idle)),
    );
    editor.applySettingsSnapshot(settings);
    editor.draft!.model = "unsaved-model";
    editor.beginConnection();
    editor.connectionDraft!.credentialDraft = "transient-fixture-key";
    editor.applySettingsSnapshot(invalidSettings);
    expect(editor.applied?.configuration.recoveryRequired).toBe(true);
    expect(editor.connectionDraft).toBeNull();
    expect(editor.dirty).toBe(false);
  });

  it("keeps the recovery state visible when retry still cannot load the database", async () => {
    const RetryConfiguration: SessionServices["settings"]["RetryConfiguration"] =
      vi.fn(() =>
        CancellablePromise.resolve({
          ...invalidSettings,
          configuration: {
            ...invalidSettings.configuration,
            message: "The settings database is still unavailable.",
          },
        }),
      );
    const session = createEditor(
      serviceWithStatus(() => CancellablePromise.resolve(idle), {
        settings: {
          GetSettings: () => CancellablePromise.resolve(invalidSettings),
          RetryConfiguration,
        },
      }),
    );

    await session.editor.load();
    expect(await session.editor.retryConfiguration()).toBe(false);
    expect(session.editor.applied?.configuration.recoveryRequired).toBe(true);
    expect(session.editor.applied?.configuration.message).toContain("database");
    expect(session.editor.configurationRetrying).toBe(false);
  });

  it("adopts a recovered profile and refreshes dependent snapshots", async () => {
    const RetryConfiguration: SessionServices["settings"]["RetryConfiguration"] =
      vi.fn(() =>
        CancellablePromise.resolve({
          ...settings,
          model: "restored-model",
          configuration: {
            recoveryRequired: false,
          },
        }),
      );
    const ListMicrophones: SessionServices["input"]["ListMicrophones"] = vi.fn(
      () => CancellablePromise.resolve([]),
    );
    const TranscriptHistory: SessionServices["history"]["TranscriptHistory"] =
      vi.fn(() => CancellablePromise.resolve([]));
    const session = createEditor(
      serviceWithStatus(() => CancellablePromise.resolve(idle), {
        settings: {
          GetSettings: () => CancellablePromise.resolve(invalidSettings),
          RetryConfiguration,
        },
        input: { ListMicrophones },
        history: { TranscriptHistory },
      }),
    );

    await session.editor.load();
    expect(await session.editor.retryConfiguration()).toBe(true);
    expect(session.editor.applied?.model).toBe("restored-model");
    expect(session.editor.applied?.configuration).toEqual({
      recoveryRequired: false,
    });
    expect(ListMicrophones).toHaveBeenCalledOnce();
    expect(TranscriptHistory).toHaveBeenCalledOnce();
  });

  it("adopts explicit defaults and drops a typed key after reset", async () => {
    const ResetConfiguration: SessionServices["settings"]["ResetConfiguration"] =
      vi.fn(() => CancellablePromise.resolve(settings));
    const session = createEditor(
      serviceWithStatus(() => CancellablePromise.resolve(idle), {
        settings: {
          GetSettings: () => CancellablePromise.resolve(invalidSettings),
          ResetConfiguration,
        },
      }),
    );
    await session.editor.load();
    session.editor.beginConnection();
    session.editor.connectionDraft!.credentialDraft = "unsaved-secret";

    expect(await session.editor.resetConfiguration()).toBe(true);
    expect(session.editor.applied?.configuration.recoveryRequired).toBe(false);
    expect(session.editor.connectionDraft).toBeNull();
    expect(session.messages.notice).toContain("Settings reset");
  });
});

describe("SettingsEditor settings snapshots", () => {
  it("adopts settings changed elsewhere and keeps edits made here", async () => {
    const session = createEditor(
      serviceWithStatus(() => CancellablePromise.resolve(idle)),
    );
    await session.editor.load();
    session.editor.draft!.language = "ja";

    session.editor.applySettingsSnapshot({
      ...structuredClone(settings),
      revision: 2,
      model: "speech/elsewhere",
    });
    expect(session.editor.applied?.model).toBe("speech/elsewhere");
    expect(session.editor.draft?.model).toBe("speech/elsewhere");
    expect(session.editor.draft?.language).toBe("ja");
    expect(session.editor.runtimeDirty).toBe(true);
  });

  it("ignores settings older than the ones it has", () => {
    const { editor } = createEditor(
      serviceWithStatus(() => CancellablePromise.resolve(idle)),
    );
    editor.applySettingsSnapshot({ ...settings, revision: 3, model: "newer" });
    editor.applySettingsSnapshot({ ...settings, revision: 2, model: "older" });
    expect(editor.applied?.model).toBe("newer");
  });

  it("notices edits and drops them on request", async () => {
    const session = createEditor(
      serviceWithStatus(() => CancellablePromise.resolve(idle)),
    );
    expect(session.editor.dirty).toBe(false);
    await session.editor.load();
    expect(session.editor.dirty).toBe(false);

    session.editor.draft!.baseURL = "https://draft.example/v1";
    expect(session.editor.dirty).toBe(true);
    session.editor.discardSettingsDraft();
    expect(session.editor.dirty).toBe(false);
    expect(session.editor.draft!.baseURL).toBe("https://example.test/v1");
  });

  it("keeps draft fields and nested headers independent from applied settings", async () => {
    const session = createEditor(
      serviceWithStatus(() => CancellablePromise.resolve(idle)),
    );

    await session.editor.load();
    await session.editor.refreshDevices();
    if (!session.editor.draft?.headers)
      throw new Error("expected settings headers");
    session.editor.draft.baseURL = "https://draft.example/v1";
    session.editor.draft.holdShortcut = "Ctrl+Alt+Space";
    session.editor.draft.headers["X-Test"] = "draft";

    expect(session.editor.applied).toMatchObject({
      baseURL: "https://example.test/v1",
      headers: { "X-Test": "applied" },
    });
    expect(session.editor.applied?.holdShortcut).toBeUndefined();
  });

  it("replaces both snapshots after Go confirms a successful save", async () => {
    const SaveSettings: SessionServices["settings"]["SaveSettings"] = ({
      settings: draft,
    }) =>
      CancellablePromise.resolve({
        ...settings,
        ...draft,
        baseURL: "https://confirmed.example/v1",
        headers: draft.headers == null ? draft.headers : { ...draft.headers },
      });
    const session = createEditor(
      serviceWithStatus(() => CancellablePromise.resolve(idle), {
        settings: { SaveSettings },
      }),
    );

    await session.editor.load();
    await session.editor.refreshDevices();
    if (!session.editor.draft?.headers)
      throw new Error("expected settings headers");
    session.editor.draft.baseURL = "https://draft.example/v1";
    session.editor.draft.overlayEnabled = false;
    session.editor.draft.overlaySizePercent = 125;
    session.editor.draft.overlayOpacityPercent = 80;
    session.editor.draft.overlayTopOffset = 42;
    session.editor.draft.overlayGlowPercent = 50;
    session.editor.draft.headers["X-Test"] = "saved";
    await session.editor.save();

    expect(session.editor.draft?.baseURL).toBe("https://confirmed.example/v1");
    expect(session.editor.applied?.baseURL).toBe(
      "https://confirmed.example/v1",
    );
    expect(session.editor.applied?.headers).toEqual({ "X-Test": "saved" });
    expect(session.editor.applied?.overlayEnabled).toBe(false);
    expect(session.editor.applied?.overlaySizePercent).toBe(125);
    expect(session.editor.applied?.overlayOpacityPercent).toBe(80);
    expect(session.editor.applied?.overlayTopOffset).toBe(42);
    expect(session.editor.applied?.overlayGlowPercent).toBe(50);
    expect(session.editor.draft?.headers).not.toBe(
      session.editor.applied?.headers,
    );
  });

  it("persists completion of the one-time setup without sending credential drafts", async () => {
    const SaveSettings: SessionServices["settings"]["SaveSettings"] = vi.fn(
      ({ settings: draft }) =>
        CancellablePromise.resolve({ ...draft, setupCompleted: true }),
    );
    const session = createEditor(
      serviceWithStatus(() => CancellablePromise.resolve(idle), {
        settings: { SaveSettings },
      }),
    );
    await session.editor.load();
    await session.editor.refreshDevices();

    expect(await session.editor.completeSetup()).toBe(true);
    expect(SaveSettings).toHaveBeenCalledWith({
      settings: expect.objectContaining({ setupCompleted: true }),
    });
    expect(session.editor.applied?.setupCompleted).toBe(true);
    expect(session.editor.draft?.setupCompleted).toBe(true);
    // The page itself changes to "Ready to dictate"; no second message.
    expect(session.messages.notice).toBe("");
  });

  it("keeps the launch material active and requests a restart after changing Mica", async () => {
    const SaveSettings: SessionServices["settings"]["SaveSettings"] = ({
      settings: draft,
    }) =>
      CancellablePromise.resolve({
        ...settings,
        ...draft,
        useMica: true,
        micaActive: false,
      });
    const session = createEditor(
      serviceWithStatus(() => CancellablePromise.resolve(idle), {
        settings: { SaveSettings },
      }),
    );

    await session.editor.load();
    await session.editor.refreshDevices();
    if (!session.editor.draft) throw new Error("expected settings");
    session.editor.draft.useMica = true;
    await session.editor.save();

    expect(session.editor.applied?.useMica).toBe(true);
    expect(session.editor.applied?.micaActive).toBe(false);
    expect(session.messages.notice).toContain("Restart the app");
  });

  it("keeps the applied snapshot unchanged when saving fails", async () => {
    const response = CancellablePromise.withResolvers<Settings>();
    const session = createEditor(
      serviceWithStatus(() => CancellablePromise.resolve(idle), {
        settings: { SaveSettings: () => response.promise },
      }),
    );

    await session.editor.load();
    await session.editor.refreshDevices();
    if (!session.editor.draft) throw new Error("expected settings");
    session.editor.draft.baseURL = "https://rejected.example/v1";
    const saving = session.editor.save();
    response.reject(new Error("save failed"));
    await saving;

    expect(session.editor.draft.baseURL).toBe("https://rejected.example/v1");
    expect(session.editor.applied?.baseURL).toBe("https://example.test/v1");
  });

  it("keeps an edit made while the previous one is being saved", async () => {
    const first = CancellablePromise.withResolvers<Settings>();
    const SaveSettings = vi
      .fn<SessionServices["settings"]["SaveSettings"]>()
      .mockImplementationOnce(() => first.promise)
      .mockImplementation(({ settings }) =>
        CancellablePromise.resolve({ ...settings, revision: 3 } as Settings),
      );
    const { editor } = createEditor(
      serviceWithStatus(() => CancellablePromise.resolve(idle), {
        settings: { SaveSettings },
      }),
    );
    editor.applySettingsSnapshot(settings);
    editor.draft!.language = "ja";
    const saving = editor.save();
    await vi.waitFor(() => expect(SaveSettings).toHaveBeenCalledOnce());
    editor.draft!.overlaySizePercent = 125;
    first.resolve({
      ...structuredClone(settings),
      language: "ja",
      revision: 2,
    });
    expect(await saving).toBe(true);
    expect(editor.applied).toMatchObject({ language: "ja" });
    expect(editor.draft!.overlaySizePercent).toBe(125);
    expect(editor.runtimeDirty).toBe(true);

    expect(await editor.save()).toBe(true);
    expect(SaveSettings.mock.calls[1][0].settings).toMatchObject({
      language: "ja",
      overlaySizePercent: 125,
    });
    expect(editor.dirty).toBe(false);
  });

  it("changes one thing from the main window without sending unfinished edits", async () => {
    const SaveSettings = vi.fn<SessionServices["settings"]["SaveSettings"]>(
      (request) =>
        CancellablePromise.resolve({
          ...request.settings,
          revision: 2,
        } as Settings),
    );
    const { editor } = createEditor(
      serviceWithStatus(() => CancellablePromise.resolve(idle), {
        settings: { SaveSettings },
      }),
    );
    editor.applySettingsSnapshot(settings);
    editor.draft!.maxDurationSeconds = 0;

    expect(
      await editor.updateQuickSettings(
        {
          model: "speech/faster",
          postProcessing: { model: "processor/faster", styling: "formal" },
        },
        "stt-model",
      ),
    ).toBe(true);
    expect(SaveSettings).toHaveBeenCalledWith({
      settings: expect.objectContaining({
        model: "speech/faster",
        maxDurationSeconds: settings.maxDurationSeconds,
        postProcessing: expect.objectContaining({
          model: "processor/faster",
          styling: "formal",
        }),
      }),
    });
    expect(editor.draft!.model).toBe("speech/faster");
    expect(editor.draft!.maxDurationSeconds).toBe(0);
  });

  it("keeps applied settings unchanged when a quick update fails", async () => {
    const session = createEditor(
      serviceWithStatus(() => CancellablePromise.resolve(idle), {
        settings: {
          SaveSettings: () =>
            CancellablePromise.reject(new Error("quick save failed")),
        },
      }),
    );

    await session.editor.load();
    await session.editor.refreshDevices();
    const saved = await session.editor.updateQuickSettings(
      { model: "rejected-model" },
      "stt-model",
    );

    expect(saved).toBe(false);
    expect(session.editor.applied?.model).toBe("speech/stt");
    expect(session.messages.error).toContain("quick save failed");
  });

  it("persists the compact quick controls through the confirmed settings snapshot", async () => {
    let received:
      Parameters<SessionServices["settings"]["SaveSettings"]>[0] | undefined;
    const SaveSettings: SessionServices["settings"]["SaveSettings"] = vi.fn(
      (request) => {
        received = request;
        return CancellablePromise.resolve(request.settings);
      },
    );
    const session = createEditor(
      serviceWithStatus(() => CancellablePromise.resolve(idle), {
        settings: { SaveSettings },
      }),
    );
    await session.editor.load();
    await session.editor.refreshDevices();

    expect(
      await session.editor.updateQuickSettings(
        {
          microphoneID: "usb-mic",
          vadEnabled: false,
          silenceTrimming: false,
          autoStopEnabled: false,
          silenceSplitting: false,
          maxDurationSeconds: 262,
          autoInsert: false,
          historyEnabled: true,
          overlayEnabled: false,
          postProcessing: { enabled: true },
        },
        "vad-enabled",
      ),
    ).toBe(true);

    expect(received?.settings).toMatchObject({
      microphoneID: "usb-mic",
      vadEnabled: false,
      silenceTrimming: false,
      autoStopEnabled: false,
      silenceSplitting: false,
      maxDurationSeconds: 262,
      autoInsert: false,
      historyEnabled: true,
      overlayEnabled: false,
      postProcessing: { enabled: true },
    });
    expect(session.editor.microphoneChoice).toBe("usb-mic");
  });

  it("persists a processing behavior without changing its stored profile-specific values", async () => {
    let received:
      Parameters<SessionServices["settings"]["SaveSettings"]>[0] | undefined;
    const SaveSettings: SessionServices["settings"]["SaveSettings"] = vi.fn(
      (request) => {
        received = request;
        return CancellablePromise.resolve({ ...settings, ...request.settings });
      },
    );
    const session = createEditor(
      serviceWithStatus(() => CancellablePromise.resolve(idle), {
        settings: { SaveSettings },
      }),
    );
    await session.editor.load();
    await session.editor.refreshDevices();

    expect(
      await session.editor.updateQuickSettings(
        {
          postProcessing: {
            preset: PostProcessingPreset.PostProcessingPresetS1Mini,
          },
        },
        "processing-profile",
      ),
    ).toBe(true);

    expect(received?.settings.postProcessing).toMatchObject({
      preset: PostProcessingPreset.PostProcessingPresetS1Mini,
      systemPrompt: "Clean the transcript.",
      styling: "semi-casual",
      structure: "prose",
      context: "general",
    });
  });

  it("serializes quick changes so each save starts from the latest confirmed snapshot", async () => {
    const requests: Settings[] = [];
    const first = CancellablePromise.withResolvers<Settings>();
    const SaveSettings: SessionServices["settings"]["SaveSettings"] = vi.fn(
      (request) => {
        requests.push(request.settings);
        if (requests.length === 1) return first.promise;
        return CancellablePromise.resolve(request.settings);
      },
    );
    const session = createEditor(
      serviceWithStatus(() => CancellablePromise.resolve(idle), {
        settings: { SaveSettings },
      }),
    );
    await session.editor.load();
    await session.editor.refreshDevices();

    const delivery = session.editor.updateQuickSettings(
      { autoInsert: false },
      "delivery",
    );
    const model = session.editor.updateQuickSettings(
      { model: "speech/new" },
      "stt-model",
    );
    await Promise.resolve();
    first.resolve({ ...settings, autoInsert: false });

    expect(await delivery).toBe(true);
    expect(await model).toBe(true);
    expect(requests).toHaveLength(2);
    expect(requests[1]).toMatchObject({
      autoInsert: false,
      model: "speech/new",
    });
  });
});

describe("SettingsEditor microphone inventory", () => {
  it("refreshes devices without rewriting the selected microphone", async () => {
    let request = 0;
    const ListMicrophones: SessionServices["input"]["ListMicrophones"] = vi.fn(
      () =>
        CancellablePromise.resolve(
          request++ === 0
            ? [
                { id: "", name: "System default microphone", default: true },
                { id: "usb-mic", name: "USB microphone", default: false },
              ]
            : [{ id: "webcam-mic", name: "Webcam microphone", default: true }],
        ),
    );
    const session = createEditor(
      serviceWithStatus(() => CancellablePromise.resolve(idle), {
        input: { ListMicrophones },
      }),
    );
    await session.editor.load();
    await session.editor.refreshDevices();
    session.editor.chooseMicrophone("usb-mic");

    await session.editor.refreshDevices();

    expect(session.editor.devices).toEqual([
      { id: "webcam-mic", name: "Webcam microphone", default: true },
    ]);
    expect(session.editor.microphoneChoice).toBe("usb-mic");
    expect(session.editor.draft?.microphoneID).toBe("usb-mic");
  });

  it("debounces repeated refreshes while enumeration is pending", async () => {
    const response = CancellablePromise.withResolvers<
      { id: string; name: string; default: boolean }[] | null
    >();
    const ListMicrophones: SessionServices["input"]["ListMicrophones"] = vi.fn(
      () => response.promise,
    );
    const session = createEditor(
      serviceWithStatus(() => CancellablePromise.resolve(idle), {
        input: { ListMicrophones },
      }),
    );

    const first = session.editor.refreshDevices();
    await session.editor.refreshDevices();
    response.resolve([
      { id: "usb-mic", name: "USB microphone", default: true },
    ]);
    await first;

    expect(ListMicrophones).toHaveBeenCalledOnce();
    expect(session.editor.devices).toHaveLength(1);
    expect(session.editor.devicesBusy).toBe(false);
  });
});

describe("Transcription control drafts", () => {
  it("keeps unsaved nested controls separate from applied settings", async () => {
    const session = createEditor(
      serviceWithStatus(() => CancellablePromise.resolve(idle)),
    );
    await session.editor.load();
    if (!session.editor.draft || !session.editor.applied)
      throw new Error("settings missing");
    session.editor.draft.transcriptionOptions.prompt = "unsaved context";
    session.editor.draft.vocabulary.terms = "unsaved terms";
    session.editor.draft.transcriptionOptions.temperatureOverride = true;
    expect(session.editor.applied.transcriptionOptions).toEqual(
      settings.transcriptionOptions,
    );
  });
});

describe("Cleanup generation control drafts", () => {
  it("keeps unsaved nested options separate from applied settings", async () => {
    const session = createEditor(
      serviceWithStatus(() => CancellablePromise.resolve(idle)),
    );
    await session.editor.load();
    if (!session.editor.draft || !session.editor.applied)
      throw new Error("settings missing");
    session.editor.draft.postProcessing.generationOptions.maxOutputTokens = 8192;
    session.editor.draft.postProcessing.generationOptions.disableReasoning = true;
    expect(session.editor.applied.postProcessing.generationOptions).toEqual(
      settings.postProcessing.generationOptions,
    );
  });
});

it("changes Voice mode without changing the selected connection/model or Audio file", async () => {
  const initial = structuredClone(settings);
  const services = serviceWithStatus(() => CancellablePromise.resolve(idle));
  services.settings.SaveSettings = vi.fn((request) =>
    CancellablePromise.resolve({ ...initial, ...request.settings }),
  );
  const { editor } = createEditor(services);
  editor.applySettingsSnapshot(initial);
  const before = structuredClone(editor.applied!);
  expect(
    await editor.updateQuickSettings(
      { voiceTranscription: { realtime: true } },
      "voice-transcription",
    ),
  ).toBe(true);
  expect(editor.applied?.voiceTranscription.realtime).toBe(true);
  expect(editor.applied?.voiceTranscription.model).toBe(
    before.voiceTranscription.model,
  );
  expect(editor.applied?.voiceTranscription.baseURL).toBe(
    before.voiceTranscription.baseURL,
  );
  expect(editor.applied?.savedConnections.selected).toEqual(
    before.savedConnections.selected,
  );
  expect(editor.applied?.model).toBe(before.model);
  expect(editor.applied?.baseURL).toBe(before.baseURL);
  expect(editor.applied?.transcriptionOptions).toEqual(
    before.transcriptionOptions,
  );
  expect(
    await editor.updateQuickSettings({ model: "file-new-model" }, "stt-model"),
  ).toBe(true);
  expect(editor.applied?.voiceTranscription).toEqual({
    ...before.voiceTranscription,
    realtime: true,
  });
});

describe("shared vocabulary draft", () => {
  it("keeps edits separate from applied settings and restores them on discard", () => {
    const { editor } = createEditor(
      serviceWithStatus(() => CancellablePromise.resolve(idle)),
    );
    editor.applySettingsSnapshot(settings);
    editor.draft!.vocabulary.terms = "Freehand\nNew York";
    editor.draft!.vocabulary.voice = true;
    expect(editor.applied!.vocabulary.terms).toBe("");
    expect(editor.applied!.vocabulary.voice).toBe(false);
    expect(editor.dirty).toBe(true);
    editor.discardSettingsDraft();
    expect(editor.draft!.vocabulary).toEqual(settings.vocabulary);
    expect(editor.dirty).toBe(false);
  });
});
