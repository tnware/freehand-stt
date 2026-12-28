import { describe, expect, it } from "vitest";
import { settings } from "$lib/stores/session-fixtures";
import {
  copySettings,
  mergeSettings,
  quickSettingsDraft,
} from "./settingsDraft";

describe("audio-file language quick settings", () => {
  it.each(["fr", "auto"])(
    "changes file language to %s without changing Voice or the applied snapshot",
    (language) => {
      const applied = structuredClone(settings);
      applied.language = "ja";
      applied.voiceTranscription.language = "en";
      const before = structuredClone(applied);

      const next = quickSettingsDraft(applied, { language });

      expect(next.language).toBe(language);
      expect(next.voiceTranscription).toEqual(before.voiceTranscription);
      expect(next.rememberedModels).toEqual(before.rememberedModels);
      expect(applied).toEqual(before);
    },
  );
});

it("NeMo drafts do not mutate confirmed Voice or file options", () => {
  const applied = structuredClone(settings);
  const before = structuredClone(applied);
  const draft = copySettings(applied);
  draft.voiceTranscription.transcriptionOptions.nemo.normalize = true;
  draft.transcriptionOptions.nemo.disablePunctuation = true;
  expect(applied).toEqual(before);
});

describe("settings saved while something else is being edited", () => {
  it("keeps newer edits and takes everything else from the save", () => {
    const base = copySettings(settings);
    const draft = copySettings(base);
    draft.overlaySizePercent = 130;
    draft.postProcessing.styling = "formal";
    const next = copySettings(base);
    next.language = "ja";
    next.postProcessing.model = "saved-model";
    const merged = mergeSettings(base, draft, next);
    expect(merged).toMatchObject({
      language: "ja",
      overlaySizePercent: 130,
      postProcessing: { styling: "formal", model: "saved-model" },
    });
  });

  it("tells an edit on its way from one made since", () => {
    const base = copySettings(settings);
    base.historyEnabled = false;
    base.autoInsert = true;
    const sent = copySettings(base);
    sent.historyEnabled = true;
    sent.overlaySizePercent = 130;
    // History was turned off again before the save answered.
    const draft = copySettings(sent);
    draft.historyEnabled = false;
    const kept = { historyEnabled: false, overlaySizePercent: 130 };
    expect(mergeSettings(base, draft, sent, sent)).toMatchObject(kept);
    // Another change can be announced before the save is part of it.
    const other = copySettings(base);
    other.autoInsert = false;
    expect(mergeSettings(base, draft, other, sent)).toMatchObject({
      ...kept,
      autoInsert: false,
    });
  });

  it("drops a model edit meant for the server a feature has left", () => {
    const base = copySettings(settings);
    const draft = copySettings(base);
    draft.textToSpeech.model = "edited-for-the-old-server";
    const next = copySettings(base);
    next.savedConnections.selected = {
      ...next.savedConnections.selected,
      speech: "new-server",
    };
    next.textToSpeech.model = "new-server-model";
    expect(mergeSettings(base, draft, next).textToSpeech.model).toBe(
      "new-server-model",
    );
  });
});
