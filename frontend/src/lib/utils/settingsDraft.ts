import { Purpose } from "$bindings/savedconnection";
import type { Settings } from "$lib/state";
import {
  applyModel,
  applyModelOptions,
  modelFor,
  modelOptions,
} from "./modelSettings";

export type QuickSettingsPatch = Partial<
  Pick<
    Settings,
    | "microphoneID"
    | "vadEnabled"
    | "silenceTrimming"
    | "autoStopEnabled"
    | "silenceSplitting"
    | "maxDurationSeconds"
    | "autoInsert"
    | "liveInsert"
    | "historyEnabled"
    | "appearanceMode"
    | "overlayEnabled"
    | "language"
  >
> & {
  voiceTranscription?: Partial<Settings["voiceTranscription"]>;
  model?: string;
  textToSpeech?: Partial<
    Pick<
      Settings["textToSpeech"],
      "enabled" | "model" | "voice" | "speed" | "options"
    >
  >;
  postProcessing?: Partial<
    Pick<
      Settings["postProcessing"],
      "enabled" | "model" | "preset" | "styling" | "structure" | "context"
    >
  >;
};

/** A separate copy of settings, whether plain or being edited. */
export const copySettings = (settings: Settings): Settings => {
  const copy = JSON.parse(JSON.stringify(settings)) as Settings;
  copy.microphoneID ??= "";
  copy.savedConnections.entries ??= [];
  return copy;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

/**
 * Takes `next`, except where `draft` was changed after `base` was copied. While
 * edits are being saved, `sent` tells a change made since from one on its way.
 */
function keepEdits(
  base: unknown,
  draft: unknown,
  next: unknown,
  sent: unknown,
): unknown {
  if (isRecord(base) && isRecord(draft) && isRecord(next)) {
    const merged: Record<string, unknown> = {};
    for (const key of new Set([...Object.keys(next), ...Object.keys(draft)])) {
      const value = keepEdits(
        base[key],
        draft[key],
        next[key],
        isRecord(sent) ? sent[key] : sent,
      );
      if (value !== undefined) merged[key] = value;
    }
    return merged;
  }
  // Changed since, or still on its way: the answer to that save settles it.
  return same(draft, sent) && same(sent, base) ? next : draft;
}

/**
 * Newly saved settings with the edits made since they were sent. A feature that
 * moved to another server takes that server's model rather than an edit meant
 * for the old one.
 */
export function mergeSettings(
  base: Settings,
  draft: Settings,
  next: Settings,
  sent = base,
): Settings {
  const merged = keepEdits(base, draft, next, sent) as Settings;
  for (const purpose of [
    Purpose.Voice,
    Purpose.Transcription,
    Purpose.Cleanup,
    Purpose.Speech,
  ])
    if (
      draft.savedConnections.selected?.[purpose] !==
      next.savedConnections.selected?.[purpose]
    )
      applyModelOptions(
        merged,
        purpose,
        modelFor(next, purpose),
        modelOptions(next, purpose),
      );
  return merged;
}

/** Builds a quick-control save without changing the confirmed settings snapshot. */
export function quickSettingsDraft(
  settings: Settings,
  patch: QuickSettingsPatch,
): Settings {
  const next = copySettings(settings);
  if (patch.voiceTranscription) {
    if (
      patch.voiceTranscription.model !== undefined &&
      !applyModel(next, Purpose.Voice, patch.voiceTranscription.model.trim())
    )
      throw new Error("Reload settings before selecting a Voice model.");
    next.voiceTranscription = {
      ...next.voiceTranscription,
      ...patch.voiceTranscription,
    };
  }
  if (patch.textToSpeech) {
    const { model, ...options } = patch.textToSpeech;
    if (model !== undefined && !applyModel(next, Purpose.Speech, model.trim()))
      throw new Error("Reload settings before selecting a speech model.");
    next.textToSpeech = { ...next.textToSpeech, ...options };
  }
  if (
    patch.model !== undefined &&
    !applyModel(next, Purpose.Transcription, patch.model.trim())
  )
    throw new Error("Reload settings before selecting a model.");
  if (patch.microphoneID !== undefined) next.microphoneID = patch.microphoneID;
  if (patch.language !== undefined) next.language = patch.language;
  if (patch.vadEnabled !== undefined) next.vadEnabled = patch.vadEnabled;
  if (patch.silenceTrimming !== undefined)
    next.silenceTrimming = patch.silenceTrimming;
  if (patch.autoStopEnabled !== undefined)
    next.autoStopEnabled = patch.autoStopEnabled;
  if (patch.silenceSplitting !== undefined) {
    next.silenceSplitting = patch.silenceSplitting;
  }
  if (patch.maxDurationSeconds !== undefined) {
    next.maxDurationSeconds = patch.maxDurationSeconds;
  }
  if (patch.liveInsert !== undefined) next.liveInsert = patch.liveInsert;
  if (patch.autoInsert !== undefined) next.autoInsert = patch.autoInsert;
  if (patch.historyEnabled !== undefined)
    next.historyEnabled = patch.historyEnabled;
  if (patch.appearanceMode !== undefined)
    next.appearanceMode = patch.appearanceMode;
  if (patch.overlayEnabled !== undefined)
    next.overlayEnabled = patch.overlayEnabled;
  if (
    patch.postProcessing?.model !== undefined &&
    !applyModel(next, Purpose.Cleanup, patch.postProcessing.model.trim())
  )
    throw new Error("Reload settings before selecting a model.");
  if (patch.postProcessing) {
    next.postProcessing = {
      ...next.postProcessing,
      ...patch.postProcessing,
    };
  }
  return next;
}
