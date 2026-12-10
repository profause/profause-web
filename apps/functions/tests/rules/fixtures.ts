import {
  newsItemSchema,
  newsSourceSchema,
  reviewEventSchema,
  type NewsItem,
  type NewsSource,
  type ReviewEvent,
} from '@profause-web/shared';

/**
 * Fixtures for the rule tests. Every fixture is parsed by the shared zod contract
 * before it is handed to Firestore, so a rule test can never pass on a document the
 * application could not have produced (docs/ARCHITECTURE.md §5).
 *
 * The addresses here are placeholders (`example.test`) on purpose: the real
 * administrator's address is a decision record and env/config value, never a literal
 * in source (ADR-004).
 */

export const ADMIN_UID = 'uid-admin-0001';
export const ADMIN_EMAIL = 'admin@example.test';
export const OTHER_ADMIN_UID = 'uid-admin-0002';
export const OTHER_ADMIN_EMAIL = 'second-admin@example.test';
export const USER_UID = 'uid-reader-0001';
export const USER_EMAIL = 'reader@example.test';

/** Custom claims for an administrator token. */
export const ADMIN_CLAIMS = { admin: true, email: ADMIN_EMAIL } as const;

/** Claims a signed-in but unauthorized user carries — used to prove denial, not to pass. */
export const READER_CLAIMS = { email: USER_EMAIL } as const;

const FINGERPRINT = 'd'.repeat(64);

export function newsItemFixture(overrides: Partial<NewsItem> = {}): NewsItem {
  const item: NewsItem = {
    id: 'news-0001',
    title: 'Astro 7.5 ships a smaller client runtime',
    description: 'Static output, view transitions and a smaller client bundle.',
    originalUrl: 'https://example.test/astro-7-5?utm_source=rss',
    canonicalUrl: 'https://example.test/astro-7-5',
    fingerprint: FINGERPRINT,
    sourceId: 'src-astro',
    sourceName: 'Astro Blog',
    category: 'frontend',
    tags: ['astro', 'static'],
    publishedAt: '2026-12-09T10:00:00Z',
    collectedAt: '2026-12-09T12:00:00Z',
    status: 'pending_review',
    ...overrides,
  };

  newsItemSchema.parse(item);
  return item;
}

export function reviewEventFixture(overrides: Partial<ReviewEvent> = {}): ReviewEvent {
  const event: ReviewEvent = {
    id: 'event-0001',
    newsItemId: 'news-0001',
    action: 'approve',
    actorUid: ADMIN_UID,
    actorEmail: ADMIN_EMAIL,
    at: '2026-12-09T13:00:00Z',
    ...overrides,
  };

  reviewEventSchema.parse(event);
  return event;
}

export function sourceFixture(overrides: Partial<NewsSource> = {}): NewsSource {
  const source: NewsSource = {
    id: 'src-astro',
    name: 'Astro Blog',
    feedUrl: 'https://example.test/astro/feed.xml',
    enabled: true,
    categories: ['frontend'],
    ...overrides,
  };

  newsSourceSchema.parse(source);
  return source;
}
