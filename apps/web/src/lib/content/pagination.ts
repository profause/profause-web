/**
 * Pagination for listing pages.
 *
 * The URL shape is ADR-005's: no trailing slash, page one is the base path, later
 * pages live under `…/page/N`. Building the href here rather than in the page keeps
 * `getStaticPaths` and the pager links in agreement — the two drifting apart is how
 * a site ends up with a page 2 that nothing links to, or a link to a page that was
 * never generated.
 */

export interface Page<T> {
  /** 1-based page number. */
  number: number;
  items: T[];
  /** The page's URL, ready for an `href` and for `getStaticPaths` params. */
  href: string;
}

export interface PaginateOptions {
  pageSize: number;
  /** The listing's base path, `/blog` or `/blog/tags/astro`. */
  basePath: string;
}

function normalizeBasePath(basePath: string): string {
  const trimmed = basePath.replace(/\/+$/, '');

  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

/** The href of a page, following ADR-005: `/blog`, `/blog/page/2`, no trailing slash. */
export function paginationHref(basePath: string, page: number): string {
  const base = normalizeBasePath(basePath);
  if (page <= 1) return base;

  return `${base === '/' ? '' : base}/page/${page}`;
}

/** How many pages a list needs. An empty list still has one page, so the route exists. */
export function pageCount(total: number, pageSize: number): number {
  if (!Number.isInteger(pageSize) || pageSize < 1) {
    throw new Error(`pageSize must be a positive integer, received ${pageSize}`);
  }

  return Math.max(1, Math.ceil(total / pageSize));
}

/**
 * Split a list into pages. An empty list yields one empty page: a blog index with no
 * posts yet should render, not 404 — and with the empty state the page can say so.
 *
 * A `pageSize` below 1 throws instead of returning zero pages, because a listing that
 * silently disappears is worse than a build that says which page broke.
 */
export function paginate<T>(items: readonly T[], options: PaginateOptions): Page<T>[] {
  const { pageSize, basePath } = options;
  const count = pageCount(items.length, pageSize);

  return Array.from({ length: count }, (_, index) => {
    const number = index + 1;

    return {
      number,
      items: items.slice(index * pageSize, (index + 1) * pageSize),
      href: paginationHref(basePath, number),
    };
  });
}

/**
 * A single page's items. Out-of-range page *numbers* clamp — page 1 for anything below,
 * the last page for anything above — but a value that is not a positive integer throws,
 * because `/blog/page/abc` is a bad route rather than a request for page one: returning
 * the first page would render a blank success where a 404 belongs (T5).
 */
export function itemsForPage<T>(items: readonly T[], page: number, pageSize: number): T[] {
  if (!Number.isInteger(pageSize) || pageSize < 1) {
    throw new Error(`pageSize must be a positive integer, received ${pageSize}`);
  }
  if (!Number.isInteger(page) || page < 1) {
    throw new Error(`page must be a positive integer, received ${page}`);
  }

  const clamped = Math.min(page, pageCount(items.length, pageSize));

  return items.slice((clamped - 1) * pageSize, clamped * pageSize);
}
