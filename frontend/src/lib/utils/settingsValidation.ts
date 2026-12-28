import type { SettingsSectionID } from "$lib/navigation";

/** Presentation target for a Go validation failure, not a second validation schema. */
export interface SettingsValidationIssue {
  field: string;
  section: SettingsSectionID;
  control: string | null;
  message: string;
}

const targets: Record<string, Pick<SettingsValidationIssue, "section" | "control">> = {
  vocabulary: { section: "vocabulary", control: "vocabulary-terms" },
  "voice-transcription": {
    section: "voice-transcription",
    control: "saved-connection-voice",
  },
  "voiceTranscription.endpointing": {
    section: "voice-transcription",
    control: "voice-endpointing",
  },
  maxDurationSeconds: { section: "audio", control: "max-duration" },
  microphoneID: { section: "audio", control: "microphone-select" },
  vadMode: { section: "audio", control: null },
  vadEnabled: { section: "audio", control: "vad-enabled" },
  vadActivitySilenceMilliseconds: {
    section: "audio",
    control: "vad-activity-silence",
  },
  speechPaddingMilliseconds: { section: "audio", control: "speech-padding" },
  autoStopSilenceMilliseconds: {
    section: "audio",
    control: "automatic-stop-silence",
  },
  autoStopMinimumSpeechMilliseconds: {
    section: "audio",
    control: "automatic-stop-minimum-speech",
  },
  segmentSeconds: { section: "audio", control: "segment-duration" },
  segmentSilenceMilliseconds: { section: "audio", control: "segment-silence" },
  transcriptionTimeoutSeconds: {
    section: "server",
    control: "transcription-timeout",
  },
  fileTranscriptionTimeoutSeconds: {
    section: "server",
    control: "file-transcription-timeout",
  },
  compatibilityProfile: { section: "server", control: "saved-connection-stt" },
  baseURL: { section: "server", control: "saved-connection-stt" },
  modelProfile: { section: "server", control: "model-type" },
  language: { section: "server", control: "language" },
  postProcessing: { section: "processing", control: null },
  "postProcessing.compatibilityProfile": {
    section: "processing",
    control: "saved-connection-cleanup",
  },
  "postProcessing.baseURL": {
    section: "processing",
    control: "saved-connection-cleanup",
  },
  "postProcessing.model": { section: "processing", control: "cleanup-model" },
  "postProcessing.preset": {
    section: "processing",
    control: "cleanup-model-type",
  },
  "postProcessing.timeoutSeconds": {
    section: "processing",
    control: "cleanup-timeout",
  },
  "postProcessing.systemPrompt": {
    section: "processing",
    control: "post-processing-custom-instruction",
  },
  "postProcessing.styling": { section: "processing", control: null },
  "postProcessing.structure": { section: "processing", control: null },
  "postProcessing.context": { section: "processing", control: null },
  "textToSpeech.compatibilityProfile": {
    section: "speech",
    control: "saved-connection-speech",
  },
  "textToSpeech.baseURL": {
    section: "speech",
    control: "saved-connection-speech",
  },
  "textToSpeech.modelProfile": {
    section: "speech",
    control: "tts-model-type",
  },
  "textToSpeech.timeoutSeconds": { section: "speech", control: "tts-timeout" },
  "textToSpeech.voice": { section: "speech", control: "tts-voice" },
  "textToSpeech.options": { section: "speech", control: "tts-instructions" },
  "textToSpeech.speed": { section: "speech", control: "tts-speed" },
  appearanceMode: { section: "general", control: null },
  overlayEnabled: { section: "overlay", control: null },
  toggleShortcut: { section: "shortcuts", control: "toggle-shortcut" },
  showShortcut: { section: "shortcuts", control: "show-shortcut" },
  holdShortcut: { section: "shortcuts", control: "hold-shortcut" },
  copyShortcut: { section: "shortcuts", control: "copy-shortcut" },
};

export function settingsValidationIssue(failure: unknown): SettingsValidationIssue | null {
  if (!(failure instanceof Error)) return null;
  const detail = failure.cause;
  if (
    !detail ||
    typeof detail !== "object" ||
    !("kind" in detail) ||
    detail.kind !== "settings_validation" ||
    !("field" in detail) ||
    typeof detail.field !== "string" ||
    !("message" in detail) ||
    typeof detail.message !== "string" ||
    !Object.hasOwn(targets, detail.field)
  )
    return null;
  return {
    field: detail.field,
    ...targets[detail.field],
    message: detail.message,
  };
}

/** Says how much room is left, once that matters. */
export function lengthNote(used: number, limit: number): string {
  if (used > limit) return "Too long. Shorten it to save.";
  if (used < limit * 0.8) return "";
  return `${Math.floor((used / limit) * 100)}% of the space used`;
}

export const SETTINGS_VALIDATION = Symbol("settings-validation");
export interface SettingsValidationContext {
  readonly issue: SettingsValidationIssue | null;
  clear: () => void;
  /** Reports that a field on the page is showing the issue; returns the undo. */
  showAtField: () => () => void;
}
