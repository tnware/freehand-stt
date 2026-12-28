import { ID as Backend } from "$bindings/compatibility";
import { ID as ModelProfile } from "$bindings/modelprofile";
import type { Settings } from "$lib/state";
import type { QuickSettingsPatch } from "./settingsDraft";

export type TextDelivery = "speaking" | "stopping" | "copying";

/**
 * One switch: words appear in Freehand, on the overlay, and in the app being
 * dictated into. Turning it off keeps those choices for the next time.
 */
export function liveDictationPatch(on: true): {
  liveInsert: true;
  voiceTranscription: { realtime: true; captions: true };
};
export function liveDictationPatch(on: boolean): {
  liveInsert?: true;
  voiceTranscription: { realtime: boolean; captions?: true };
};
export function liveDictationPatch(on: boolean): QuickSettingsPatch {
  return on
    ? {
        liveInsert: true,
        voiceTranscription: { realtime: true, captions: true },
      }
    : { voiceTranscription: { realtime: false } };
}

/**
 * The switch on the Transcription page. Someone who already said where words
 * should appear keeps that; otherwise turning it on would show nothing.
 */
export function setLiveDictation(settings: Settings, on: boolean) {
  const { liveInsert, voiceTranscription } = liveDictationPatch(on);
  if (on && (settings.liveInsert || overlayShowsWords(settings))) {
    settings.voiceTranscription.realtime = true;
    return;
  }
  if (liveInsert !== undefined) settings.liveInsert = liveInsert;
  Object.assign(settings.voiceTranscription, voiceTranscription);
}

/** Why words cannot be typed before Stop, or "" when they can. The recorder checks its own settings again. */
export function typingWhileSpeakingBlocked(settings: Settings): string {
  const voice = settings.voiceTranscription;
  if (
    voice.compatibilityProfile === Backend.VLLM ||
    voice.compatibilityProfile === Backend.VLLMOmni
  )
    return "vLLM can still change its words until you stop, so they cannot be typed before then.";
  // The user picks both, so name the one that is keeping this off.
  const typingServer =
    voice.compatibilityProfile === Backend.NeMoSpeechV1 ||
    voice.compatibilityProfile === Backend.LlamaCPP;
  const typeable =
    (voice.compatibilityProfile === Backend.NeMoSpeechV1 &&
      voice.modelProfile === ModelProfile.Nemotron35) ||
    (voice.compatibilityProfile === Backend.LlamaCPP &&
      voice.modelProfile === ModelProfile.VoxtralRealtime);
  if (!typeable && typingServer && !voice.managedInstanceID)
    return "Typing as you speak needs Nemotron 3.5 on NeMo-Speech.cpp or Voxtral Mini Realtime on llama.cpp. If this server runs one of them, choose it as the model type on the Transcription page.";
  if (!typeable)
    return voice.managedInstanceID
      ? "This model gives its text when you stop. Nemotron 3.5 Streaming can type as you speak."
      : `Typing as you speak needs Nemotron 3.5 on NeMo-Speech.cpp or Voxtral Mini Realtime on llama.cpp. This server’s type is ${serverType(settings)}.`;
  if (settings.postProcessing.enabled)
    return "Cleanup is on. It needs the whole text, so text is typed when you stop.";
  return "";
}

const serverType = (settings: Settings) =>
  settings.compatibilityProfiles.transcription?.find(
    (p) => p.id === settings.voiceTranscription.compatibilityProfile,
  )?.label ?? "not set";

/** Why live dictation cannot be turned on, or "" when it can. */
export function liveDictationBlocked(settings: Settings): string {
  const voice = settings.voiceTranscription;
  const server = settings.compatibilityProfiles.transcription?.find(
    (p) => p.id === voice.compatibilityProfile,
  );
  const model = settings.modelProfiles.voiceTranscription?.find(
    (p) => p.id === voice.modelProfile,
  );
  if (server?.capabilities.realtime && model?.capabilities.realtime) return "";
  if (voice.managedInstanceID)
    return "This model gives its text when you stop. Nemotron 3.5 Streaming shows words as you speak.";
  return server?.capabilities.realtime
    ? "Needs a model that works while you speak. If yours does, choose it as the model type."
    : `This server’s type is ${serverType(settings)}, which has no live dictation. If it runs NeMo-Speech.cpp, llama.cpp or vLLM, edit the server and choose that type.`;
}

/** Cleanup is the only thing that would hold back, or is holding back, live typing. */
export const cleanupDelaysTyping = (settings: Settings): boolean =>
  textDelivery({
    ...settings,
    postProcessing: { ...settings.postProcessing, enabled: false },
  }) === "speaking";

/** What a dictation really does with its text, whatever else is saved. */
export function textDelivery(settings: Settings): TextDelivery {
  if (!settings.autoInsert) return "copying";
  return settings.liveInsert &&
    settings.voiceTranscription.realtime &&
    !typingWhileSpeakingBlocked(settings)
    ? "speaking"
    : "stopping";
}

/** Typing as you speak needs live dictation, so choosing it turns that on too. */
export function chooseTextDelivery(settings: Settings, value: TextDelivery) {
  settings.autoInsert = value !== "copying";
  if (value === "stopping") settings.liveInsert = false;
  if (value !== "speaking") return;
  settings.liveInsert = true;
  if (!settings.voiceTranscription.realtime)
    Object.assign(
      settings.voiceTranscription,
      liveDictationPatch(true).voiceTranscription,
    );
}

export const overlayShowsWords = (settings: Settings): boolean =>
  settings.overlayEnabled && settings.voiceTranscription.captions;

const MODIFIERS = new Set(
  "alt option cmd command cmdorctrl control ctrl meta shift super win".split(
    " ",
  ),
);

/**
 * Held Ctrl, Shift, Alt or Win keys would turn typed words into commands, so
 * the recorder keeps the words until a held shortcut like that is released.
 */
export const holdDelaysTyping = (settings: Settings): boolean =>
  textDelivery(settings) === "speaking" &&
  (settings.holdShortcut ?? "")
    .split("+")
    .some((key) => MODIFIERS.has(key.trim().toLowerCase()));
