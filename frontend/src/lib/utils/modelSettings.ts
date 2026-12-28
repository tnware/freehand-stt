import { Purpose } from "$bindings/savedconnection";
import { ID, type Profile } from "$bindings/modelprofile";
import { PostProcessingPreset } from "$bindings/config";
import type { Options, TranscriptionOptions } from "$bindings/modelsettings";
import type { TranscriptionOptions as InferenceTranscriptionOptions } from "$bindings/config";
import type { Settings } from "$lib/state";
import { liveDictationPatch } from "./liveDictation";

export function modelFor(settings: Settings, purpose: Purpose): string {
  return purpose === Purpose.Voice
    ? settings.voiceTranscription.model
    : purpose === Purpose.Transcription
      ? settings.model
      : purpose === Purpose.Cleanup
        ? settings.postProcessing.model
        : settings.textToSpeech.model;
}
/** A server is chosen, but not which of its models to use. */
export function modelMissing(settings: Settings, purpose: Purpose): boolean {
  const target =
    purpose === Purpose.Voice
      ? settings.voiceTranscription
      : purpose === Purpose.Cleanup
        ? settings.postProcessing
        : purpose === Purpose.Speech
          ? settings.textToSpeech
          : settings;
  if (
    !settings.savedConnections.selected?.[purpose] ||
    target.managedInstanceID ||
    target.model.trim()
  )
    return false;
  const profiles =
    purpose === Purpose.Cleanup
      ? settings.compatibilityProfiles.postProcessing
      : purpose === Purpose.Speech
        ? settings.compatibilityProfiles.speech
        : settings.compatibilityProfiles.transcription;
  return !profiles?.find(({ id }) => id === target.compatibilityProfile)
    ?.capabilities.serverLoadedModel;
}
export function rememberedModels(settings: Settings, purpose: Purpose) {
  const connection = settings.savedConnections.selected?.[purpose];
  return (settings.rememberedModels?.entries ?? []).filter(
    (e) => e.connectionID === connection && e.purpose === purpose,
  );
}
function transcriptionOptions(
  options: InferenceTranscriptionOptions,
): TranscriptionOptions {
  return {
    nemo: { ...options.nemo },
    prompt: options.prompt,
    temperatureOverride: options.temperatureOverride,
    temperature: options.temperature,
  };
}

export function modelOptions(settings: Settings, purpose: Purpose): Options {
  const base: Options = {
    speech: { language: "", instructions: "" },
    profile: ID.Generic,
    transcription: {
      nemo: {
        disablePunctuation: false,
        normalize: false,
        profanityFilter: false,
        endpointingMilliseconds: 0,
      },
      prompt: "",
      temperatureOverride: false,
      temperature: 0,
    },
    cleanup: {
      limitOutputTokens: false,
      maxOutputTokens: 0,
      disableReasoning: false,
    },
    voice: "",
  };
  if (purpose === Purpose.Voice)
    return {
      ...base,
      profile: settings.voiceTranscription.modelProfile,
      transcription: transcriptionOptions(
        settings.voiceTranscription.transcriptionOptions,
      ),
    };
  if (purpose === Purpose.Transcription)
    return {
      ...base,
      profile: settings.modelProfile || ID.Generic,
      transcription: transcriptionOptions(settings.transcriptionOptions),
    };
  if (purpose === Purpose.Cleanup) {
    const p = settings.postProcessing;
    return {
      ...base,
      profile:
        p.preset === PostProcessingPreset.PostProcessingPresetS1Mini
          ? ID.S1Mini
          : ID.Generic,
      cleanup: { ...p.generationOptions },
    };
  }
  return {
    ...base,
    profile: settings.textToSpeech.modelProfile || ID.Generic,
    speech: { ...settings.textToSpeech.options },
    voice: settings.textToSpeech.voice,
  };
}
export function savedModelOptions(
  settings: Settings,
  purpose: Purpose,
  model: string,
): Options | undefined {
  return (
    rememberedModels(settings, purpose).find((e) => e.model === model)
      ?.options ?? settings.rememberedModels?.defaults?.[purpose]
  );
}
export function applyModel(
  settings: Settings,
  purpose: Purpose,
  model: string,
): boolean {
  const options = savedModelOptions(settings, purpose, model);
  if (!options) return false;
  applyModelOptions(settings, purpose, model, options);
  return true;
}
/** Keeps the wanted mode if this model has it, otherwise its only mode. */
export function voiceRealtime(
  settings: Settings,
  profile: ID,
  wanted: boolean,
): boolean {
  if (settings.modelProfiles.voiceLiveOnly?.includes(profile)) return true;
  return (
    wanted &&
    !!settings.modelProfiles.voiceTranscription?.find((p) => p.id === profile)
      ?.capabilities.realtime
  );
}
export function applyModelOptions(
  settings: Settings,
  purpose: Purpose,
  model: string,
  options: Options,
) {
  // The remembered DTO represents model behavior only; task state stays in place.
  const o = {
    ...options,
    transcription: {
      ...options.transcription,
      nemo: { ...options.transcription.nemo },
    },
    cleanup: { ...options.cleanup },
  };
  if (purpose === Purpose.Voice) {
    const realtime = voiceRealtime(
      settings,
      o.profile,
      settings.voiceTranscription.realtime,
    );
    if (realtime && !settings.voiceTranscription.realtime) {
      const live = liveDictationPatch(true);
      settings.liveInsert = live.liveInsert;
      Object.assign(settings.voiceTranscription, live.voiceTranscription);
    }
    Object.assign(settings.voiceTranscription, {
      model,
      modelProfile: o.profile,
      transcriptionOptions: {
        ...settings.voiceTranscription.transcriptionOptions,
        ...o.transcription,
      },
      realtime,
    });
  } else if (purpose === Purpose.Transcription) {
    settings.model = model;
    settings.modelProfile = o.profile;
    settings.transcriptionOptions = {
      ...settings.transcriptionOptions,
      ...o.transcription,
    };
  } else if (purpose === Purpose.Cleanup) {
    Object.assign(settings.postProcessing, {
      model,
      preset:
        o.profile === ID.S1Mini
          ? PostProcessingPreset.PostProcessingPresetS1Mini
          : PostProcessingPreset.PostProcessingPresetGeneric,
      generationOptions: o.cleanup,
    });
  } else {
    Object.assign(settings.textToSpeech, {
      model,
      modelProfile: o.profile,
      voice: o.voice,
      options: { ...o.speech },
    });
  }
  return true;
}

/** The kinds of model Freehand knows on the server this feature uses. */
export function modelTypes(settings: Settings, purpose: Purpose): Profile[] {
  const catalog = settings.modelProfiles;
  return knownFirst(
    (purpose === Purpose.Voice
      ? catalog.voiceTranscription
      : purpose === Purpose.Transcription
        ? catalog.transcription
        : purpose === Purpose.Cleanup
          ? catalog.postProcessing
          : catalog.speech) ?? [],
  );
}

/** "Other model" reads as the way out, so it closes the list. */
export const knownFirst = (types: Profile[]): Profile[] => [
  ...types.filter((type) => type.id !== ID.Generic),
  ...types.filter((type) => type.id === ID.Generic),
];

/** The library calls the one without special support "Generic". */
export const modelTypeName = (type: Profile): string =>
  type.id === ID.Generic ? "Other model" : type.name;

/** Says which kind of model this is, starting from that kind's own options. */
export function applyModelType(
  settings: Settings,
  purpose: Purpose,
  id: ID,
): boolean {
  const type = modelTypes(settings, purpose).find((entry) => entry.id === id);
  if (!type) return false;
  if (purpose === Purpose.Cleanup) {
    settings.postProcessing.preset =
      id === ID.S1Mini
        ? PostProcessingPreset.PostProcessingPresetS1Mini
        : PostProcessingPreset.PostProcessingPresetGeneric;
    return true;
  }
  const defaults = settings.rememberedModels?.defaults?.[purpose];
  const options = modelOptions(settings, purpose);
  const voice = type.voices?.includes(options.voice)
    ? options.voice
    : id === ID.Qwen3TTS
      ? "ryan"
      : id === ID.MagpieTTS
        ? "default"
        : options.voice || type.voices?.[0] || "alloy";
  applyModelOptions(settings, purpose, modelFor(settings, purpose), {
    ...(defaults ?? options),
    profile: id,
    voice,
  });
  const target =
    purpose === Purpose.Voice
      ? settings.voiceTranscription
      : purpose === Purpose.Transcription
        ? settings
        : null;
  if (
    target &&
    type.languages?.length &&
    !type.languages.some(({ code }) => code === target.language)
  )
    target.language = type.languages[0].code;
  return true;
}
