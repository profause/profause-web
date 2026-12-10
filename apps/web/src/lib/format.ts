/**
 * Date formatting for the public site.
 *
 * Two rules that are easy to get wrong and expensive to notice later:
 *   - every frontmatter date is parsed as UTC midnight (`2026-10-29`);
 *   - it is formatted in UTC too, otherwise a reader in a negative-offset timezone
 *     sees the previous day for every entry.
 *
 * `formatDate` is deliberately absolute (no "3 days ago"): the pages are static, so
 * a relative label would freeze at build time and be wrong forever.
 */
/**
 * Exported so a test can assert the timezone is pinned rather than observe it by
 * luck: a machine in UTC cannot tell a UTC formatter from a local one.
 */
export const DATE_FORMAT_OPTIONS = {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
} as const satisfies Intl.DateTimeFormatOptions;

const DATE_FORMAT = new Intl.DateTimeFormat('en-GB', DATE_FORMAT_OPTIONS);

const SHORT_DATE_FORMAT = new Intl.DateTimeFormat('en-GB', {
  ...DATE_FORMAT_OPTIONS,
  month: 'short',
});

/** `2026-10-29` → `29 October 2026`. Accepts a `Date` or an ISO string. */
export function formatDate(value: Date | string): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) {
    throw new Error(`formatDate received an invalid date: ${String(value)}`);
  }
  return DATE_FORMAT.format(date);
}

/** Machine-readable form for `datetime` attributes: `2026-10-29`. */
export function toDateAttribute(value: Date | string): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) {
    throw new Error(`toDateAttribute received an invalid date: ${String(value)}`);
  }
  return date.toISOString().slice(0, 10);
}

/** A short `<time>` label for lists: `29 Oct 2026`. */
export function formatShortDate(value: Date | string): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) {
    throw new Error(`formatShortDate received an invalid date: ${String(value)}`);
  }
  return SHORT_DATE_FORMAT.format(date);
}
