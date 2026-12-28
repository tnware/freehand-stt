import {
  HistoryOutcome,
  HistorySource,
  type HistoryEntry,
} from "$bindings/history";

export type HistorySourceFilter = "all" | "voice" | "audio-file";

/** Filter only the retained entries supplied by the history owner. */
export function filterHistoryEntries(
  entries: readonly HistoryEntry[],
  query: string,
  source: HistorySourceFilter,
): HistoryEntry[] {
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const wantedSource =
    source === "voice"
      ? HistorySource.HistorySourceVoice
      : HistorySource.HistorySourceAudioFile;

  return entries.filter((entry) => {
    if (source !== "all" && entry.details.source !== wantedSource) return false;
    if (terms.length === 0) return true;
    const searchable = [
      entry.text,
      entry.rawText,
      entry.processedText ?? "",
      entry.details.fileName ?? "",
    ]
      .join("\n")
      .toLowerCase();
    return terms.every((term) => searchable.includes(term));
  });
}

/** Keep a selection while it remains visible; otherwise show the first match. */
export function selectedHistoryEntry(
  entries: readonly HistoryEntry[],
  id: number | null,
): HistoryEntry | undefined {
  return entries.find((entry) => entry.id === id) ?? entries[0];
}

/** The time for today's transcripts, and the day for older ones. */
export function completedLabel(completedAt: string, now = new Date()): string {
  const completed = new Date(completedAt);
  if (completed.toDateString() === now.toDateString())
    return completed.toLocaleTimeString([], {
      hour: "numeric",
      minute: "2-digit",
    });
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (completed.toDateString() === yesterday.toDateString()) return "Yesterday";
  return completed.toLocaleDateString([], { month: "short", day: "numeric" });
}

/** Outcomes the person may still need to do something about. */
export function needsAttention(entry: HistoryEntry): boolean {
  return (
    entry.outcome === HistoryOutcome.HistoryFailed ||
    entry.outcome === HistoryOutcome.HistoryCopyRequired ||
    entry.outcome === HistoryOutcome.HistoryPartlyTyped
  );
}
