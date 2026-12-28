import { describe, expect, it } from "vitest";
import { ID as Backend } from "$bindings/compatibility";
import { ID as ModelProfile } from "$bindings/modelprofile";
import { settings } from "$lib/stores/session-fixtures";
import {
  chooseTextDelivery,
  holdDelaysTyping,
  liveDictationPatch,
  overlayShowsWords,
  setLiveDictation,
  textDelivery,
  typingWhileSpeakingBlocked,
} from "./liveDictation";
import { Purpose } from "$bindings/savedconnection";
import { applyModelOptions, modelOptions } from "./modelSettings";
import { quickSettingsDraft } from "./settingsDraft";

/** A model that can type live, with everything about live dictation off. */
const plain = () => ({
  ...structuredClone(settings),
  liveInsert: false,
  autoInsert: true,
  overlayEnabled: true,
  postProcessing: { ...settings.postProcessing, enabled: false },
  voiceTranscription: {
    ...settings.voiceTranscription,
    realtime: false,
    captions: false,
    compatibilityProfile: Backend.NeMoSpeechV1,
    modelProfile: ModelProfile.Nemotron35,
  },
});
const live = () => quickSettingsDraft(plain(), liveDictationPatch(true));

describe("live dictation", () => {
  it("types and shows words on the overlay from one switch", () => {
    expect(textDelivery(live())).toBe("speaking");
    expect(overlayShowsWords(live())).toBe(true);
  });

  it("keeps the other choices when it is turned off", () => {
    const off = quickSettingsDraft(live(), liveDictationPatch(false));
    expect(textDelivery(off)).toBe("stopping");
    expect(off.liveInsert).toBe(true);
    expect(off.voiceTranscription.captions).toBe(true);
  });

  it("comes back as it was, but never without showing words anywhere", () => {
    const value = live();
    chooseTextDelivery(value, "stopping");
    setLiveDictation(value, false);
    setLiveDictation(value, true);
    expect(textDelivery(value)).toBe("stopping");
    expect(value.voiceTranscription.realtime).toBe(true);
    const nowhere = plain();
    setLiveDictation(nowhere, true);
    expect(textDelivery(nowhere)).toBe("speaking");
  });

  it("never turns typing on for someone who copies text themselves", () => {
    const copying = plain();
    copying.autoInsert = false;
    expect(
      textDelivery(quickSettingsDraft(copying, liveDictationPatch(true))),
    ).toBe("copying");
  });

  it("comes on fully with a model that only works live", () => {
    const value = plain();
    value.modelProfiles.voiceLiveOnly = [ModelProfile.VoxtralRealtime];
    applyModelOptions(value, Purpose.Voice, "voxtral", {
      ...modelOptions(value, Purpose.Voice),
      profile: ModelProfile.VoxtralRealtime,
    });
    expect(value.voiceTranscription.realtime).toBe(true);
    expect(value.liveInsert).toBe(true);
    expect(overlayShowsWords(value)).toBe(true);
  });

  it("is turned on by choosing to type while speaking", () => {
    const value = plain();
    value.autoInsert = false;
    chooseTextDelivery(value, "speaking");
    expect(textDelivery(value)).toBe("speaking");
    expect(overlayShowsWords(value)).toBe(true);
    chooseTextDelivery(value, "stopping");
    expect(textDelivery(value)).toBe("stopping");
    expect(value.voiceTranscription.realtime).toBe(true);
  });
});

describe("typing before Stop", () => {
  type Value = ReturnType<typeof live>;
  it.each<[string, (value: Value) => void]>([
    ["cleanup", (s) => (s.postProcessing.enabled = true)],
    ["vLLM", (s) => (s.voiceTranscription.compatibilityProfile = Backend.VLLM)],
    [
      "another model",
      (s) => (s.voiceTranscription.modelProfile = ModelProfile.Generic),
    ],
  ])("is reported as unavailable with %s", (_name, change) => {
    const value = live();
    expect(typingWhileSpeakingBlocked(value)).toBe("");
    change(value);
    expect(typingWhileSpeakingBlocked(value)).not.toBe("");
    expect(textDelivery(value)).toBe("stopping");
  });

  it.each([
    ["Ctrl+Win", true],
    ["CmdOrCtrl+Shift+D", true],
    ["F13", false],
    ["", false],
  ])("waits for a held %s: %s", (shortcut, waits) => {
    const value = live();
    value.holdShortcut = shortcut;
    expect(holdDelaysTyping(value)).toBe(waits);
    value.liveInsert = false;
    expect(holdDelaysTyping(value)).toBe(false);
  });
});
