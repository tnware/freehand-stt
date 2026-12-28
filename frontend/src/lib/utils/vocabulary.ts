/** The words in a vocabulary list, which separates them by lines or commas. */
export const vocabularyTerms = (terms = ""): string[] =>
  terms
    .split(/[\r\n,]/)
    .map((term) => term.trim())
    .filter(Boolean);
