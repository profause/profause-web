/**
 * The announcement for a search result count (F28).
 *
 * It lives here rather than inline in the combobox's `<script>` because the interesting
 * case cannot be reached from a browser on today's content: the index holds five
 * documents and the box asks for eight, so the total and the shown count are always
 * equal and the "showing M" branch never runs. A pure function is the only instrument
 * that can hold the boundary — a browser row written for `12 matches, showing 10` would
 * either need fixtures the site does not have or pass with that branch deleted.
 *
 * The query is not part of the label. The combobox echoes it, the empty state's own
 * message names it, and a count that repeats it is re-announced on every keystroke.
 */

/**
 * `total` is every match in the index, `shown` is how many the combobox rendered.
 * Returns `''` for no matches: the empty state announces its own sentence, and `"0
 * matches"` beside a list of nothing would be a second, worse message.
 */
export function resultCountLabel(total: number, shown: number): string {
  // A caller error, not an empty result: one `searchIndex` call produces both numbers,
  // so `shown > total` means a stale or mismatched pair, and rendering it would
  // announce "5 matches, showing 10". Rejected the way `searchIndex` rejects a bad
  // limit rather than quietly repaired into a string that looks plausible.
  if (shown > total) {
    throw new Error(`shown (${shown}) cannot exceed total (${total})`);
  }

  if (total === 0) return '';

  const noun = total === 1 ? 'match' : 'matches';

  // Dead on today's content — five documents against a limit of eight — so this branch
  // never runs on the built site and no browser check can hold it. It starts running
  // past eight matching documents; the unit rows in `search-label.test.ts` are what
  // keep it honest until then, which is why they exist at all.
  return total > shown ? `${total} ${noun}, showing ${shown}` : `${total} ${noun}`;
}
