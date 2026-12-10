import { fold } from './content/fold';

/**
 * The terms a query matched, for the chips a result row shows (F38).
 *
 * Search matches `terms` as well as titles, summaries and bodies, so a result can be
 * ranked by a word the row does not otherwise contain: `rss` returns two documents and
 * neither shows it in its title or summary. The chips are the answer to "why is this row
 * here", and they are display only — `searchIndex` still decides what matches and in what
 * order, and this module never adds or removes a result.
 *
 * The token rule is deliberately the same one `searchIndex` uses in
 * `src/lib/content/search.ts`: fold, then split on anything that is not a letter, a
 * number, `+` or `#`, so `c++` stays one token and `c#` does not become `c`. It is
 * duplicated here rather than exported from there because that module is Content's and
 * this one is the presentation side; if `tokens()` is ever exported, this should call it
 * instead.
 *
 * A term is shown when **any** query token appears in it, not when every token does: a
 * two-word query may match one word in a term and the other in the body, and the term is
 * still part of why the row is here.
 */
export function matchedTerms(terms: readonly string[], query: string): string[] {
  const tokens = fold(query)
    .split(/[^\p{L}\p{N}+#]+/u)
    .filter((token) => token.length > 0);
  if (tokens.length === 0) return [];

  const seen = new Set<string>();
  const matched: string[] = [];

  for (const term of terms) {
    const folded = fold(term);
    if (!tokens.some((token) => folded.includes(token))) continue;
    // One chip per term: `RSS` and `rss` are the same term as far as a reader is
    // concerned, and two chips that differ only in case read as a bug.
    if (seen.has(folded)) continue;
    seen.add(folded);
    matched.push(term);
  }

  return matched;
}
