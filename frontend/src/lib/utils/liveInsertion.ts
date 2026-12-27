import { ID as Backend } from "$bindings/compatibility";
import { ID as ModelProfile } from "$bindings/modelprofile";
import type { Settings } from "$lib/state";

/** Presentation only; the recorder checks its immutable settings independently. */
export function liveInsertionUnavailableReason(settings: Settings): string {
  if (!settings.autoInsert)
    return "Choose Type into app to type words as you speak.";
  if (settings.postProcessing.enabled)
    return "Turn off transcript cleanup to type words as you speak. With cleanup on, text is delivered after Stop.";
  const voice = settings.voiceTranscription;
  if (
    voice.compatibilityProfile === Backend.VLLM ||
    voice.compatibilityProfile === Backend.VLLMOmni
  )
    return "vLLM finalizes the transcript after Stop. Live previews are not typed.";
  const typeable =
    (voice.compatibilityProfile === Backend.NeMoSpeechV1 &&
      voice.modelProfile === ModelProfile.Nemotron35) ||
    (voice.compatibilityProfile === Backend.LlamaCPP &&
      voice.modelProfile === ModelProfile.VoxtralRealtime);
  if (!typeable)
    return "Requires Nemotron 3.5 on NeMo-Speech.cpp or Voxtral Mini Realtime on llama.cpp.";
  if (!voice.realtime)
    return "Enable Realtime transcription on the Transcription page first.";
  return "";
}

/** Describe the effective delivery mode without treating previews as final text. */
export function realtimeDeliverySummary(settings: Settings): string {
  if (!settings.autoInsert)
    return "Stop to finish. The transcript stays ready for you to copy.";
  if (settings.liveInsert && !liveInsertionUnavailableReason(settings))
    return "Words are typed as you speak. Cancel does not remove text already typed.";
  return settings.postProcessing.enabled
    ? "Stop to finish and clean up the transcript before delivery."
    : "Stop to finish and deliver the transcript.";
}
