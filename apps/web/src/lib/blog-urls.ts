/**
 * Blog listing URLs (P3-02 routes): the taxonomy index, tag pages and category pages.
 *
 * One builder per shape, because a page that composes `` `/blog/tags/${slug}` `` itself
 * drifts the moment the shape changes — the same argument `pagination.ts` makes about
 * pagers, applied to taxonomy links. Every link and every `getStaticPaths` uses these,
 * so a tag is reachable by exactly one URL.
 *
 * `src/lib/content/**` (P3-02, T5) will publish `term.href`; when it does, these two
 * functions delegate to it and callers here do not change.
 */

/** The taxonomy index: every tag in use, and a section for categories. */
export const TAXONOMY_HREF = '/blog/tags';

/** The blog listing's base path: page 1 is here, later pages are `${BLOG_HREF}/page/N`. */
export const BLOG_HREF = '/blog';

/** The listing's page size. Page 1 is `/blog`, later pages are `/blog/page/N`. */
export const BLOG_PAGE_SIZE = 10;

/** `/blog/tags/<slug>` — no trailing slash (ADR-005). */
export function tagHref(slug: string): string {
  return `${TAXONOMY_HREF}/${slug}`;
}

/** `/blog/categories/<slug>` — no trailing slash (ADR-005). */
export function categoryHref(slug: string): string {
  return `/blog/categories/${slug}`;
}
