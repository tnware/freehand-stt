import type { SpeakerResult } from "$bindings/filetranscription";

/** Millisecond precision, with the same clock labels as the copy formatter. */
export function speakerTime(seconds: number): string {
  const ms = Math.round(seconds * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  const hours = Math.floor(ms / 3600000);
  const minutes = Math.floor(ms / 60000) % 60;
  const fraction = String(ms % 1000)
    .padStart(3, "0")
    .replace(/0+$/, "");
  return (
    (hours ? pad(hours) + ":" : "") +
    pad(minutes) +
    ":" +
    pad(Math.floor(ms / 1000) % 60) +
    (fraction ? "." + fraction : "")
  );
}

/** Whole seconds, for scanning. Exact times stay in ranges and copied text. */
export function speakerClock(seconds: number): string {
  return speakerTime(Math.floor(seconds));
}

/** Each lane uses at most two SVG paths regardless of recording length. */
export function speakerTimeline(result: SpeakerResult, activityView: boolean) {
  const activity = result.activity ?? [];
  const measured = activityView && result.activity != null;
  const turns = result.turns ?? [];
  const rows = measured
    ? activity.map((interval, index) => ({
        index,
        speakerId: interval.speakerId,
        originalSpeakerId: interval.speakerId,
        text: "",
        timing: interval,
      }))
    : turns.map((turn, index) => ({ ...turn, index }));
  const labels = result.speakers ?? [];
  const lanes = labels.map((speaker, i) => ({
    ...speaker,
    fallback: "Speaker " + (i + 1),
    color: "oklch(63% 0.14 " + ((255 + i * 137.5) % 360) + ")",
    path: "",
    dividers: "",
    count: 0,
  }));
  if (rows.some((row) => !row.speakerId))
    lanes.push({
      id: "",
      name: "",
      label: "Unknown",
      fallback: "Unknown",
      color: "var(--muted-foreground)",
      path: "",
      dividers: "",
      count: 0,
    });
  const byId = new Map(lanes.map((lane) => [lane.id, lane]));
  let end = 0;
  let untimed = 0;
  for (const row of rows) {
    if (!row.timing) {
      untimed++;
      continue;
    }
    const lane = byId.get(row.speakerId);
    if (!lane) continue;
    const span = row.timing;
    end = Math.max(end, span.end);
    lane.count++;
    lane.path += `M${span.start} 0H${span.end}V1H${span.start}Z`;
    // Show the boundary when a correction puts touching turns in one lane.
    // A line preserves the time scale without inventing a pause.
    const previous = rows[row.index - 1];
    if (
      !measured &&
      previous?.speakerId === row.speakerId &&
      previous.timing?.end === span.start
    )
      lane.dividers += `M${span.start} 0V1`;
  }
  return {
    measured,
    rows,
    lanes,
    byId,
    end,
    untimed,
    corrected: turns.some((turn) => turn.speakerId !== turn.originalSpeakerId),
  };
}
