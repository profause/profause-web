import type { NewsItem } from '@profause-web/shared';

/**
 * Public news selection and outbound-link safety (P2-07).
 *
 * Until ADR-002 is decided the page is driven by a fixture of `NewsItem`s; this
 * module is the part that survives the switch to the build-time snapshot, because
 * it decides *what may be shown* and *what may become an `href`*.
 *
 * Two independent gates, on purpose. The shared contract already restricts
 * `originalUrl`/`canonicalUrl` to `http(s)`, but a page that trusts its input is one
 * `as` cast away from rendering `javascript:alert(1)` as a link, and Phase 4 will
 * read these values out of Firestore, not out of the schema. So the renderer asks
 * `safeExternalUrl` at the point where the value becomes an attribute.
 */

/** Statuses a visitor may see. `pending_review` and `rejected` never leave the desk. */
const PUBLIC_STATUSES: ReadonlySet<NewsItem['status']> = new Set(['approved', 'published']);

export function isPublicNewsItem(item: NewsItem): boolean {
  return PUBLIC_STATUSES.has(item.status);
}

/**
 * The items the public pages may render, newest feed date first.
 *
 * Ordering is by `publishedAt` (the feed's own timestamp), falling back to
 * `collectedAt`, so an item with a broken feed date does not sort to 1970 and
 * disappear off the end of the list.
 */
export function selectPublicNews(items: readonly NewsItem[]): NewsItem[] {
  return items
    .filter(isPublicNewsItem)
    .slice()
    .sort((a, b) => sortKey(b).localeCompare(sortKey(a)));
}

function sortKey(item: NewsItem): string {
  const value = item.publishedAt || item.collectedAt;
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? '' : new Date(time).toISOString();
}

/**
 * `value` as an `href`, or `null` when it must not become one.
 *
 * Only absolute `http(s)` URLs pass. Relative values, `javascript:`, `data:`,
 * `file:`, protocol-relative `//host` and anything unparseable return `null`, and
 * the caller renders the text without a link.
 */
export function safeExternalUrl(value: string | undefined | null): string | null {
  if (typeof value !== 'string' || value.trim() === '') {
    return null;
  }
  const trimmed = value.trim();
  // Reject scheme-relative URLs before URL parsing: `//evil.example` inherits the
  // page's scheme and is not what a feed meant to publish.
  if (trimmed.startsWith('//') || trimmed.startsWith('/')) {
    return null;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }
  if (parsed.username !== '' || parsed.password !== '') {
    // `https://user:pass@host/` hides the real host from a reader scanning the text.
    return null;
  }
  return parsed.toString();
}

/** What a card shows as its headline text: the editor's summary wins over the feed's. */
export function displaySummary(item: NewsItem): string {
  const summary = item.summary?.trim();
  return summary !== undefined && summary !== '' ? summary : item.description;
}
