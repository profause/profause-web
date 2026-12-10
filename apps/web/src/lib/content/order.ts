/**
 * Locale-independent string ordering.
 *
 * `String.prototype.localeCompare` sorts by the runtime's default locale, which
 * comes from the environment (`LANG`, `LC_ALL`, the ICU build). Two machines can
 * therefore order the same list differently, and a listing page's order would
 * depend on who ran the build — the same class of defect as a timestamp without a
 * zone designator. `compareText` compares UTF-16 code units instead, which is
 * identical everywhere.
 *
 * The cost is that `Zebra` sorts before `apple` (capitals first) and `déjà` after
 * `deja`'s letters. That is a sorting choice, not a mistake: it is stable, it is
 * documented, and a term list is short enough that a reader still finds what they
 * want. Where a human-facing alphabetical order matters, sort by slug.
 */
export function compareText(a: string, b: string): number {
  if (a === b) return 0;

  return a < b ? -1 : 1;
}
