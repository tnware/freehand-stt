import type { Settings } from "$lib/state";

type Limits = Pick<
  Settings,
  "maxDurationSeconds" | "silenceSplitting" | "voiceTranscription"
>;

/** One upload holds 262 seconds. Live and split recordings send as they go. */
export const longestRecording = (settings: Limits): number =>
  settings.silenceSplitting || settings.voiceTranscription.realtime
    ? 3600
    : 262;

/** The saved limit, shortened to what the current setup can do. */
export function recordingLimit(settings: Limits): number {
  const longest = longestRecording(settings);
  // An emptied field stays empty while its new number is typed.
  return settings.maxDurationSeconds > longest
    ? longest
    : settings.maxDurationSeconds;
}
