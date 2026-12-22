const normalise = (text: string) =>
  text.normalize('NFKC').replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/\s+/g, ' ').trim();

export const MIN_QUOTE = 12;

/**
 * Returns the quote as it appears in the tender, or undefined if it isn't there.
 * Only spacing and curly quotes may differ. Words, numbers and case must match.
 */
export function findQuote(tenderText: string, quote: string): string | undefined {
  const wanted = normalise(quote);
  if (wanted.length < MIN_QUOTE) return undefined;
  return normalise(tenderText).includes(wanted) ? wanted : undefined;
}
