import { describe, expect, it } from 'vitest';
import { itemsForPage, pageCount, paginate, paginationHref } from './pagination';

const items = (count: number): number[] => Array.from({ length: count }, (_, index) => index + 1);

describe('pageCount', () => {
  it('rounds up to a whole page', () => {
    expect(pageCount(5, 2)).toBe(3);
    expect(pageCount(4, 2)).toBe(2);
    expect(pageCount(1, 10)).toBe(1);
  });

  it('gives an empty list one page so the index route still exists', () => {
    expect(pageCount(0, 10)).toBe(1);
  });

  it('refuses a page size below one instead of returning no pages', () => {
    expect(() => pageCount(10, 0)).toThrow(/positive integer/);
    expect(() => pageCount(10, -3)).toThrow(/positive integer/);
    expect(() => pageCount(10, 2.5)).toThrow(/positive integer/);
  });
});

describe('paginationHref', () => {
  it('follows ADR-005: no trailing slash, page one is the base path', () => {
    expect(paginationHref('/blog', 1)).toBe('/blog');
    expect(paginationHref('/blog', 2)).toBe('/blog/page/2');
    expect(paginationHref('/blog/', 3)).toBe('/blog/page/3');
    expect(paginationHref('blog', 2)).toBe('/blog/page/2');
  });

  it('handles the site root without doubling the slash', () => {
    expect(paginationHref('/', 1)).toBe('/');
    expect(paginationHref('/', 2)).toBe('/page/2');
  });

  it('clamps page numbers below one to the base path', () => {
    expect(paginationHref('/blog', 0)).toBe('/blog');
    expect(paginationHref('/blog', -1)).toBe('/blog');
  });
});

describe('paginate', () => {
  it('splits a list into pages with numbers, items and hrefs', () => {
    const pages = paginate(items(5), { pageSize: 2, basePath: '/blog' });

    expect(pages.map((page) => page.number)).toEqual([1, 2, 3]);
    expect(pages.map((page) => page.items)).toEqual([[1, 2], [3, 4], [5]]);
    expect(pages.map((page) => page.href)).toEqual(['/blog', '/blog/page/2', '/blog/page/3']);
  });

  it('does not emit an empty last page when the count divides evenly', () => {
    const pages = paginate(items(4), { pageSize: 2, basePath: '/blog' });

    expect(pages.map((page) => page.items.length)).toEqual([2, 2]);
  });

  it('emits one empty page for an empty list rather than none', () => {
    const pages = paginate([], { pageSize: 10, basePath: '/blog' });

    expect(pages).toHaveLength(1);
    expect(pages[0]).toEqual({ number: 1, items: [], href: '/blog' });
  });

  it('accepts a nested base path, as a tag listing needs', () => {
    const pages = paginate(items(3), { pageSize: 2, basePath: '/blog/tags/astro' });

    expect(pages.map((page) => page.href)).toEqual(['/blog/tags/astro', '/blog/tags/astro/page/2']);
  });
});

describe('itemsForPage', () => {
  it('returns the requested page and clamps a page number past the end', () => {
    const list = items(5);

    expect(itemsForPage(list, 2, 2)).toEqual([3, 4]);
    expect(itemsForPage(list, 99, 2)).toEqual([5]);
  });

  it('throws on a page that is not a positive integer instead of returning page one (T5)', () => {
    // `/blog/page/abc` and `/blog/page/0` are bad routes. Returning the first page
    // renders a blank success where a 404 belongs, and the two spellings of "broken"
    // would look like working pagination.
    for (const page of [0, -5, 1.5, Number.NaN]) {
      expect(() => itemsForPage(items(5), page, 2), String(page)).toThrow(
        /page must be a positive integer/,
      );
    }
  });

  it('validates the page size like pageCount does', () => {
    expect(() => itemsForPage(items(5), 1, 0)).toThrow(/positive integer/);
  });
});
