import { describe, expect, it } from 'vitest';
import { matchedTerms } from './search-terms';

/**
 * The chips a result row shows (F38).
 *
 * Every row here is a case the built site cannot produce on demand — the corpus has one
 * `RSS` article and no `C++` one — so the matching rule is pinned where it can be
 * exercised. The browser row in `scripts/verify/search.mjs` covers the one case the
 * corpus does have: `rss` returns documents whose title and summary do not contain it.
 */
describe('matchedTerms', () => {
  it('returns the term the query hit, in its own casing', () => {
    expect(matchedTerms(['RSS', 'Astro'], 'rss')).toEqual(['RSS']);
  });

  it('returns a term per token when the tokens hit different terms', () => {
    expect(matchedTerms(['Astro', 'UX'], 'astro ux')).toEqual(['Astro', 'UX']);
  });

  it('matches inside a word, as search does, and folds case and accents', () => {
    expect(matchedTerms(['Datenmodellierung'], 'MODELL')).toEqual(['Datenmodellierung']);
    expect(matchedTerms(['déjà vu'], 'deja')).toEqual(['déjà vu']);
  });

  it('keeps `+` and `#` inside a token instead of splitting on them', () => {
    expect(matchedTerms(['C++', 'C#'], 'c++')).toEqual(['C++']);
    // `#` needs its own query: the row above names both terms, so a split rule that kept
    // `+` and dropped `#` still answered `c++` correctly (F45). With `#` as the query the
    // two characters are tested separately, which is the only way this row can see the
    // difference between them.
    expect(matchedTerms(['C++', 'C#'], 'c#')).toEqual(['C#']);
  });

  it('returns nothing when no term carries a token', () => {
    expect(matchedTerms(['Astro'], 'rss')).toEqual([]);
    expect(matchedTerms([], 'rss')).toEqual([]);
  });

  it('returns nothing for a query with no tokens', () => {
    // The same rule as `searchIndex`: an empty or whitespace query is not a query, so it
    // must not turn every term into a chip.
    expect(matchedTerms(['Astro'], '')).toEqual([]);
    expect(matchedTerms(['Astro'], '   ')).toEqual([]);
    expect(matchedTerms(['Astro'], '· ·')).toEqual([]);
  });

  it('shows one chip for a term that differs only in case', () => {
    expect(matchedTerms(['RSS', 'rss'], 'rss')).toEqual(['RSS']);
  });
});
