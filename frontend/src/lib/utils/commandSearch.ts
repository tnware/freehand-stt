/** What a palette entry can be found by, most telling first. */
export interface Searchable {
  label: string;
  /** Words people type for this that its label does not contain. */
  keywords?: string;
  /** Running text about it. A match here is only a hint. */
  description?: string;
}

const LABEL_START = 8;
const LABEL_PART = 4;
/** The first keyword is what an entry is best known for. */
const KEYWORD_FIRST = 3.5;
const KEYWORD_START = 3;
const KEYWORD_PART = 2;
const DESCRIPTION = 1;

const startsWord = (text: string, word: string) =>
  text.startsWith(word) || text.includes(` ${word}`);

/** How well every word matches, or 0 when one of them does not. */
export function searchScore(entry: Searchable, query: string): number {
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const label = entry.label.toLocaleLowerCase();
  const keywords = entry.keywords?.toLocaleLowerCase() ?? "";
  const description = entry.description?.toLocaleLowerCase() ?? "";
  let total = 0;
  for (const word of words) {
    const score = startsWord(label, word)
      ? LABEL_START
      : label.includes(word)
        ? LABEL_PART
        : keywords.startsWith(word)
          ? KEYWORD_FIRST
          : startsWord(keywords, word)
            ? KEYWORD_START
            : keywords.includes(word)
              ? KEYWORD_PART
              : description.includes(word)
                ? DESCRIPTION
                : 0;
    if (!score) return 0;
    total += score;
  }
  return total;
}

/** Best matches first; entries that match equally well keep their order. */
export function searchEntries<T extends Searchable>(
  entries: readonly T[],
  query: string,
): T[] {
  if (!query.trim()) return [...entries];
  return entries
    .map((entry) => ({ entry, score: searchScore(entry, query) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .map(({ entry }) => entry);
}
