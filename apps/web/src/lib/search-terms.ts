import { tokens } from './content/search';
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
 * The token rule is not restated here: `tokens()` in `src/lib/content/search.ts` is the one
 * `searchIndex` ranks with, exported for this module to call (F45). A second split would
 * drift without any test noticing, because each side's rows would pin its own copy and
 * neither would pin the other — `c++` was the drift that stayed green. Calling it means a
 * change to the rule moves the ranking and the chips in the same commit.
 *
 * What pins it is `search-terms.test.ts` and `search.test.ts`, not the browser chip rows:
 * the shipped corpus holds one token those rows exercise, `rss`, and no `+`/`#` drift
 * changes it, so dropping `#` from `tokens()` left the browser pass at 36/36 while the
 * unit row failed (measured at `9cc6e79`, F60). The browser covers the half its corpus can
 * see; a row that serves its own `C++`/`C#` document covers the other half.
 *
 * A term is shown when **any** query token appears in it, not when every token does: a
 * two-word query may match one word in a term and the other in the body, and the term is
 * still part of why the row is here.
 */
export function matchedTerms(terms: readonly string[], query: string): string[] {
  const queryTokens = tokens(query);
  if (queryTokens.length === 0) return [];

  const seen = new Set<string>();
  const matched: string[] = [];

  for (const term of terms) {
    const folded = fold(term);
    if (!queryTokens.some((token) => folded.includes(token))) continue;
    // One chip per term: `RSS` and `rss` are the same term as far as a reader is
    // concerned, and two chips that differ only in case read as a bug.
    if (seen.has(folded)) continue;
    seen.add(folded);
    matched.push(term);
  }

  return matched;
}
