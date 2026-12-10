import { describe, expect, it } from 'vitest';
import { resultCountLabel } from './search-label';

/**
 * The result-count announcement (F28).
 *
 * These rows are the ones a browser cannot reach: the index holds five documents and
 * the combobox asks for eight, so `total > shown` never happens on the built site. Each
 * row is pinned to one branch, and the three controls run against this file move exactly
 * the rows that branch owns — deleting the "showing" branch fails `(12, 10)` alone,
 * dropping the singular fails `(1, 1)` alone, and `>` → `>=` fails every row where the
 * limit is exactly met: `(10, 10)`, `(3, 3)` and `(1, 1)`.
 */
describe('resultCountLabel', () => {
  it('announces the total and the shown count when the limit binds', () => {
    expect(resultCountLabel(12, 10)).toBe('12 matches, showing 10');
  });

  it('announces the total alone when the limit is exactly met', () => {
    // The off-by-one: `>=` would take the "showing" branch here and say
    // "10 matches, showing 10", which is not a truncation anyone can act on.
    expect(resultCountLabel(10, 10)).toBe('10 matches');
  });

  it('announces the total alone when nothing is truncated', () => {
    expect(resultCountLabel(3, 3)).toBe('3 matches');
  });

  it('uses the singular for one match', () => {
    expect(resultCountLabel(1, 1)).toBe('1 match');
  });

  it('announces nothing when there are no matches', () => {
    // The empty state announces "No pages match “…”." itself, and it needs the query to
    // do it; this function returns `''` so that branch cannot also say "0 matches".
    expect(resultCountLabel(0, 0)).toBe('');
  });

  it('rejects a shown count larger than the total', () => {
    expect(() => resultCountLabel(5, 6)).toThrow(/shown \(6\) cannot exceed total \(5\)/);
  });
});
