/**
 * The fold: compatibility-decomposed, combining diacritical marks dropped, lowercased.
 *
 * One implementation because two consumers must agree and neither does the same job with
 * it. `termSlug` (`taxonomy.ts`) builds a tag page's URL from it, so `déjà vu` and
 * `deja vu` are one page; `searchIndex` (`search.ts`) matches a query with it, so a
 * reader who types `deja vu` finds the article tagged `déjà vu`. While this was two
 * copies, the comment in each asserted they agreed — a claim no test could make and no
 * change was obliged to keep. `fold.test.ts` now pins the agreement through the public
 * APIs (`termSlug` and `searchIndex`), which holds even if a second copy is ever pasted.
 *
 * What it does **not** do, stated because both are visible and neither is a bug:
 *
 * - The mark range is diacritical-only (`U+0300–U+036F`). Marks outside it — U+0483,
 *   U+20D0, Devanagari matras — survive the fold and therefore still distinguish two
 *   terms. Widening the range would change existing slugs, so it is a decision and not a
 *   tidy-up.
 * - Decomposing does not strip symbols: `C++` and `C#` fold to themselves, and only the
 *   slug step downstream (`[^a-z0-9]+` → `-`) collapses both to `c`. Search keeps the
 *   symbols in its tokens (`+` and `#` survive), so a `c++` query does not match a `c#`
 *   document even though both terms share one tag page. That difference is T3's
 *   behaviour on both sides, not a fold bug.
 */
export function fold(text: string): string {
  return (
    text
      .normalize('NFKD')
      // Drop the combining marks NFKD split off, so `déjà` becomes `deja`.
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
  );
}
