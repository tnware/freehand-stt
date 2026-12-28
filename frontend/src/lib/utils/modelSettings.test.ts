import { describe, expect, it } from "vitest";
import { Purpose } from "$bindings/savedconnection";
import { settings } from "$lib/stores/session-fixtures";
import { ID, type Profile } from "$bindings/modelprofile";
import {
  applyModelOptions,
  applyModelType,
  modelOptions,
} from "./modelSettings";

const purposes = [
  Purpose.Voice,
  Purpose.Transcription,
  Purpose.Cleanup,
  Purpose.Speech,
];

describe("model preference ownership", () => {
  it.each(purposes)(
    "extracts only model-owned wire fields for %s",
    (purpose) => {
      const current = structuredClone(settings);
      current.language = "ja";
      current.vocabulary = {
        terms: "Shared terms",
        boost: 4,
        voice: true,
        files: true,
      };
      const options = modelOptions(current, purpose);
      expect(Object.keys(options).sort()).toEqual([
        "cleanup",
        "profile",
        "speech",
        "transcription",
        "voice",
      ]);
      expect(Object.keys(options.transcription).sort()).toEqual([
        "nemo",
        "prompt",
        "temperature",
        "temperatureOverride",
      ]);
    },
  );

  it.each(purposes)(
    "preserves all task-owned state while applying %s",
    (purpose) => {
      const current = structuredClone(settings);
      current.language = "ja";
      current.voiceTranscription.language = "en";
      current.vocabulary = {
        terms: "Shared terms",
        voice: true,
        files: true,
        boost: 5,
      };
      current.textToSpeech.speed = 1.5;
      const before = structuredClone(current);
      const options = modelOptions(settings, purpose);
      applyModelOptions(current, purpose, "replacement", options);
      expect(current.language).toBe(before.language);
      expect(current.voiceTranscription.language).toBe(
        before.voiceTranscription.language,
      );
      expect(current.vocabulary).toEqual(before.vocabulary);
      for (const field of [
        "systemPrompt",
        "styling",
        "structure",
        "context",
      ] as const) {
        expect(current.postProcessing[field]).toBe(
          before.postProcessing[field],
        );
      }
      expect(current.textToSpeech.speed).toBe(before.textToSpeech.speed);
      expect(modelOptions(current, purpose)).toEqual(options);
    },
  );
});

describe("choosing what kind of model it is", () => {
  const type = (id: ID, extra: Partial<Profile> = {}) =>
    ({ id, capabilities: {}, ...extra }) as Profile;

  it("moves to a language and mode the model has", () => {
    const current = structuredClone(settings);
    current.voiceTranscription.language = "ja";
    current.voiceTranscription.realtime = false;
    current.modelProfiles.voiceTranscription = [
      type(ID.Generic),
      type(ID.VoxtralRealtime, {
        languages: [{ code: "auto", label: "Automatic" }],
      }),
    ];
    current.modelProfiles.voiceLiveOnly = [ID.VoxtralRealtime];
    expect(applyModelType(current, Purpose.Voice, ID.VoxtralRealtime)).toBe(
      true,
    );
    expect(current.voiceTranscription).toMatchObject({
      modelProfile: ID.VoxtralRealtime,
      language: "auto",
      realtime: true,
    });
  });

  it("starts with a voice the speech model has", () => {
    const current = structuredClone(settings);
    current.textToSpeech.voice = "alloy";
    current.modelProfiles.speech = [
      type(ID.Generic),
      type(ID.MagpieTTS, { voices: ["Jason", "Aria"] }),
    ];
    applyModelType(current, Purpose.Speech, ID.MagpieTTS);
    expect(current.textToSpeech.voice).toBe("default");
    current.textToSpeech.voice = "Aria";
    applyModelType(current, Purpose.Speech, ID.MagpieTTS);
    expect(current.textToSpeech.voice).toBe("Aria");
  });

  it("refuses a kind this server cannot run", () => {
    const current = structuredClone(settings);
    const before = structuredClone(current);
    current.modelProfiles.transcription = [type(ID.Generic)];
    before.modelProfiles.transcription = [type(ID.Generic)];
    expect(applyModelType(current, Purpose.Transcription, ID.Nemotron35)).toBe(
      false,
    );
    expect(current).toEqual(before);
  });
});
