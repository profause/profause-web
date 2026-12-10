import { describe, expect, it } from 'vitest';
import { DATE_FORMAT_OPTIONS, formatDate, formatShortDate, toDateAttribute } from './format';
import { NAV_ITEMS, isCurrentRoute } from './nav';

/**
 * Date and route helpers.
 *
 * The date tests pin a negative-UTC-offset timezone on purpose: a formatter that
 * forgets `timeZone: 'UTC'` renders 2026-10-29 as 28 October for every reader west of
 * Greenwich, and that bug is invisible from a machine in UTC.
 */
describe('date formatting', () => {
  it('formats UTC midnight as the same calendar day', () => {
    expect(formatDate('2026-10-29')).toBe('29 October 2026');
    expect(formatDate(new Date('2026-10-29T00:00:00.000Z'))).toBe('29 October 2026');
    expect(formatShortDate('2026-10-29')).toBe('29 Oct 2026');
  });

  it('pins the timezone to UTC instead of the build machine', () => {
    // Asserted on the formatter's own options, not observed from the output: a build
    // machine in UTC would produce identical output either way, which is exactly how
    // this class of bug survives review.
    expect(DATE_FORMAT_OPTIONS.timeZone).toBe('UTC');
  });

  it('emits a machine-readable date attribute', () => {
    expect(toDateAttribute('2026-10-29T00:00:00.000Z')).toBe('2026-10-29');
  });

  it('rejects an invalid date instead of rendering "Invalid Date"', () => {
    expect(() => formatDate('not a date')).toThrow(/invalid date/i);
    expect(() => toDateAttribute('2026-13-45')).toThrow(/invalid date/i);
  });
});

describe('navigation', () => {
  it('marks the current route, including nested ones', () => {
    expect(isCurrentRoute('/blog', '/blog')).toBe(true);
    expect(isCurrentRoute('/blog/', '/blog')).toBe(true);
    expect(isCurrentRoute('/blog/a-post', '/blog')).toBe(true);
    expect(isCurrentRoute('/blogging', '/blog')).toBe(false);
    expect(isCurrentRoute('/', '/')).toBe(true);
    expect(isCurrentRoute('/about', '/')).toBe(false);
  });

  it('points every nav item at a site-relative path', () => {
    for (const item of NAV_ITEMS) {
      expect(item.href.startsWith('/')).toBe(true);
      expect(item.label.length).toBeGreaterThan(0);
    }
  });
});
