import { describe, expect, it, vi } from "vitest";
import { CancellablePromise } from "@wailsio/runtime";
import { Purpose } from "$bindings/savedconnection";
import { ID as Backend } from "$bindings/compatibility";
import { ID, type Profile } from "$bindings/modelprofile";
import type { SaveSettingsRequest } from "$bindings/settings";
import { PostProcessingPreset, type Settings } from "$lib/state";
import { applyModel, modelOptions } from "$lib/utils/modelSettings";
import {
  createEditor,
  settings,
  idle,
  serviceWithStatus,
} from "./session-fixtures";

function configured() {
  const v = structuredClone(settings);
  v.savedConnections.selected = {
    stt: "shared",
    cleanup: "shared",
    speech: "shared",
  };
  v.rememberedModels.entries = [
    {
      connectionID: "shared",
      purpose: Purpose.Cleanup,
      model: "s1",
      selected: false,
      options: {
        ...modelOptions(v, Purpose.Cleanup),
        profile: ID.S1Mini,
      },
    },
    {
      connectionID: "shared",
      purpose: Purpose.Transcription,
      model: "whisper",
      selected: false,
      options: modelOptions(v, Purpose.Transcription),
    },
    {
      connectionID: "shared",
      purpose: Purpose.Speech,
      model: "voice-model",
      selected: false,
      options: {
        ...modelOptions(v, Purpose.Speech),
        voice: "voice-a",
      },
    },
    {
      connectionID: "another",
      purpose: Purpose.Cleanup,
      model: "s1",
      selected: false,
      options: {
        ...modelOptions(v, Purpose.Cleanup),
        profile: ID.Generic,
      },
    },
  ];
  return v;
}
describe("remembered model settings", () => {
  it("restores engine options and preserves task intent without mutating connection or saved values", () => {
    const v = configured();
    const connections = structuredClone(v.savedConnections);
    const timeout = v.postProcessing.timeoutSeconds;
    expect(applyModel(v, Purpose.Cleanup, "s1")).toBe(true);
    expect(v.postProcessing.preset).toBe(
      PostProcessingPreset.PostProcessingPresetS1Mini,
    );
    expect(v.postProcessing.styling).toBe(settings.postProcessing.styling);
    expect(applyModel(v, Purpose.Transcription, "whisper")).toBe(true);
    expect(v.language).toBe(settings.language);
    expect(applyModel(v, Purpose.Speech, "voice-model")).toBe(true);
    expect(v.textToSpeech.speed).toBe(settings.textToSpeech.speed);
    expect(v.textToSpeech.voice).toBe("voice-a");
    expect(v.savedConnections).toEqual(connections);
    expect(v.postProcessing.timeoutSeconds).toBe(timeout);
    v.transcriptionOptions.prompt = "draft";
    expect(
      v.rememberedModels.entries![1].options.transcription.prompt,
    ).not.toBe("draft");
  });
  it("new models use defaults and never infer S1 behavior from their names", () => {
    const v = configured();
    applyModel(v, Purpose.Cleanup, "s1");
    applyModel(v, Purpose.Cleanup, "superwhisper/s1-mini-new");
    expect(v.postProcessing.preset).toBe(
      PostProcessingPreset.PostProcessingPresetGeneric,
    );
    expect(modelOptions(v, Purpose.Cleanup)).toEqual(
      v.rememberedModels.defaults![Purpose.Cleanup],
    );
  });
  it("preserves modified options while switching and discards all model drafts", () => {
    const { editor } = createEditor(
      serviceWithStatus(() => CancellablePromise.resolve(idle)),
    );
    editor.applySettingsSnapshot(configured());
    expect(editor.chooseModel(Purpose.Cleanup, "s1")).toBe(true);
    editor.draft!.postProcessing.styling = "casual";
    expect(editor.chooseModel(Purpose.Cleanup, "new")).toBe(true);
    expect(editor.chooseModel(Purpose.Cleanup, "s1")).toBe(true);
    expect(editor.draft!.postProcessing.styling).toBe("casual");
    expect(editor.draft!.postProcessing.model).toBe("s1");
    editor.discardSettingsDraft();
    expect(editor.draft!.postProcessing.model).toBe(
      settings.postProcessing.model,
    );
  });
  it("turns a feature on with its first model, and never again after that", () => {
    const { editor } = createEditor(
      serviceWithStatus(() => CancellablePromise.resolve(idle)),
    );
    const fresh = configured();
    fresh.postProcessing = {
      ...fresh.postProcessing,
      model: "",
      enabled: false,
    };
    editor.applySettingsSnapshot(fresh);
    editor.chooseModel(Purpose.Cleanup, "s1");
    expect(editor.draft!.postProcessing.enabled).toBe(true);
    editor.draft!.postProcessing.enabled = false;
    editor.chooseModel(Purpose.Cleanup, "new");
    expect(editor.draft!.postProcessing.enabled).toBe(false);
  });
  it("quick model selection saves restored options rather than previous model options", async () => {
    const bindings = serviceWithStatus(() => CancellablePromise.resolve(idle));
    bindings.settings.SaveSettings = vi.fn((request) =>
      CancellablePromise.resolve({ ...configured(), ...request.settings }),
    );
    const { editor } = createEditor(bindings);
    editor.applySettingsSnapshot(configured());
    expect(
      await editor.updateQuickSettings(
        { postProcessing: { model: "s1" } },
        "processing-model",
      ),
    ).toBe(true);
    const request = vi.mocked(bindings.settings.SaveSettings).mock.calls[0][0];
    expect(request.settings.postProcessing.styling).toBe(
      settings.postProcessing.styling,
    );
    expect(request.settings.postProcessing.preset).toBe(
      PostProcessingPreset.PostProcessingPresetS1Mini,
    );
  });
  it("forgets a model on the server it was chosen from, after saving edits", async () => {
    const bindings = serviceWithStatus(() => CancellablePromise.resolve(idle));
    bindings.settings.SaveSettings = vi.fn((request) =>
      CancellablePromise.resolve({ ...configured(), ...request.settings }),
    );
    const { editor } = createEditor(bindings);
    editor.applySettingsSnapshot(configured());
    editor.draft!.language = "ja";
    expect(await editor.forgetModel(Purpose.Cleanup)).toBe(true);
    const [edits, forget] = vi
      .mocked(bindings.settings.SaveSettings)
      .mock.calls.map(([request]) => request);
    expect(edits.settings.language).toBe("ja");
    expect(edits.forgetModel).toBeUndefined();
    expect(forget.forgetModel?.connectionID).toBe("shared");
  });
  it("saves edits from multiple models together without changing their connection", async () => {
    const bindings = serviceWithStatus(() => CancellablePromise.resolve(idle));
    bindings.settings.SaveSettings = vi.fn((request) =>
      CancellablePromise.resolve({ ...configured(), ...request.settings }),
    );
    const { editor } = createEditor(bindings);
    editor.applySettingsSnapshot(configured());
    editor.chooseModel(Purpose.Cleanup, "s1");
    editor.draft!.postProcessing.generationOptions = {
      limitOutputTokens: true,
      maxOutputTokens: 512,
      disableReasoning: true,
    };
    editor.chooseModel(Purpose.Cleanup, "another-model");
    editor.draft!.postProcessing.generationOptions = {
      limitOutputTokens: true,
      maxOutputTokens: 256,
      disableReasoning: false,
    };
    expect(await editor.save()).toBe(true);
    const edits = vi.mocked(bindings.settings.SaveSettings).mock.calls[0][0]
      .modelEdits!;
    expect(edits).toHaveLength(2);
    expect(
      edits.find((e) => e.model === "s1")?.options.cleanup.maxOutputTokens,
    ).toBe(512);
    expect(
      edits.find((e) => e.model === "another-model")?.options.cleanup
        .maxOutputTokens,
    ).toBe(256);
    expect(edits.every((e) => e.connectionID === "shared")).toBe(true);
  });
});

describe("speech quick settings", () => {
  it("restores the chosen model's voice, preserves task speed and saves no unrelated edits", async () => {
    const bindings = serviceWithStatus(() => CancellablePromise.resolve(idle));
    bindings.settings.SaveSettings = vi.fn((request) =>
      CancellablePromise.resolve({ ...configured(), ...request.settings }),
    );
    const { editor } = createEditor(bindings);
    editor.applySettingsSnapshot(configured());
    editor.draft!.language = "ja";
    expect(
      await editor.updateQuickSettings(
        { textToSpeech: { model: " voice-model " } },
        "speech-controls",
      ),
    ).toBe(true);
    const request = vi.mocked(bindings.settings.SaveSettings).mock.calls[0][0];
    expect(request.settings.textToSpeech.model).toBe("voice-model");
    expect(request.settings.textToSpeech.voice).toBe("voice-a");
    expect(request.settings.textToSpeech.speed).toBe(
      settings.textToSpeech.speed,
    );
    expect(request.settings.language).toBe(settings.language);
    expect(
      await editor.updateQuickSettings(
        { textToSpeech: { voice: "voice-b", speed: 1.25 } },
        "speech-controls",
      ),
    ).toBe(true);
    expect(editor.applied!.textToSpeech.voice).toBe("voice-b");
    expect(editor.applied!.textToSpeech.model).toBe("voice-model");
    expect(editor.applied!.textToSpeech.speed).toBe(1.25);
  });
  it("retains the confirmed options after a failed speech save and allows retry", async () => {
    const bindings = serviceWithStatus(() => CancellablePromise.resolve(idle));
    bindings.settings.SaveSettings = vi.fn(() =>
      CancellablePromise.reject(new Error("save failed")),
    );
    const { editor } = createEditor(bindings);
    editor.applySettingsSnapshot(configured());
    expect(
      await editor.updateQuickSettings(
        { textToSpeech: { voice: "replacement" } },
        "speech-controls",
      ),
    ).toBe(false);
    expect(editor.applied!.textToSpeech.voice).toBe(
      settings.textToSpeech.voice,
    );
    expect(editor.isQuickSettingsPending("speech-controls")).toBe(false);
    bindings.settings.SaveSettings = vi.fn((request) =>
      CancellablePromise.resolve({ ...configured(), ...request.settings }),
    );
    expect(
      await editor.updateQuickSettings(
        { textToSpeech: { voice: "replacement" } },
        "speech-controls",
      ),
    ).toBe(true);
    expect(editor.applied!.textToSpeech.voice).toBe("replacement");
  });
});

it("turns a feature on together with its model, keeping unfinished edits", async () => {
  const SaveSettings = vi.fn(({ settings }: SaveSettingsRequest) =>
    CancellablePromise.resolve({
      ...settings,
      revision: 2,
    } as Settings),
  );
  const { editor } = createEditor(
    serviceWithStatus(() => CancellablePromise.resolve(idle), {
      settings: { SaveSettings },
    }),
  );
  const start = configured();
  start.postProcessing.enabled = false;
  start.modelProfiles.postProcessing = [{ id: ID.S1Mini }] as Profile[];
  editor.applySettingsSnapshot(start);
  editor.draft!.overlaySizePercent = 130;
  expect(await editor.setUpModel(Purpose.Cleanup, "tidy", ID.S1Mini)).toBe(
    true,
  );
  expect(editor.applied).toMatchObject({
    overlaySizePercent: 130,
    postProcessing: {
      enabled: true,
      model: "tidy",
      preset: PostProcessingPreset.PostProcessingPresetS1Mini,
    },
  });
  expect(editor.dirty).toBe(false);
});

it.each([true, false])(
  "a live model starts live dictation unless text was wanted at the end (%s)",
  async (liveInsert) => {
    const SaveSettings = vi.fn(({ settings }: SaveSettingsRequest) =>
      CancellablePromise.resolve({ ...settings, revision: 2 } as Settings),
    );
    const { editor } = createEditor(
      serviceWithStatus(() => CancellablePromise.resolve(idle), {
        settings: { SaveSettings },
      }),
    );
    const start = configured();
    const live = { id: ID.Nemotron35, capabilities: { realtime: true } };
    start.modelProfiles.voiceTranscription = [live] as Profile[];
    start.liveInsert = liveInsert;
    start.voiceTranscription.compatibilityProfile = Backend.NeMoSpeechV1;
    start.compatibilityProfiles.transcription = [
      { id: Backend.NeMoSpeechV1, capabilities: { realtime: true } },
    ] as Settings["compatibilityProfiles"]["transcription"];
    start.savedConnections.selected!.voice = "shared";
    editor.applySettingsSnapshot(start);
    await editor.setUpModel(Purpose.Voice, "nemotron", ID.Nemotron35);
    expect(editor.applied!.voiceTranscription.realtime).toBe(liveInsert);
  },
);
