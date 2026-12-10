import { describe, expect, it } from 'vitest';
import {
  adminClaimsSchema,
  newsCategories,
  newsCategorySchema,
  newsItemBaseSchema,
  newsItemSchema,
  newsSourceSchema,
  newsStatusSchema,
  newsStatuses,
  publishedRequiresSlug,
  reviewEventSchema,
  type AdminClaimsParsed,
  type NewsItem,
  type NewsItemInput,
  type NewsItemParsed,
  type NewsSourceParsed,
  type ReviewEventParsed,
} from '../index.js';

const fingerprint = 'a'.repeat(64);

/**
 * Compile-time key parity between the schema output and the §5 interface.
 * Structural assignability alone misses a field that only `NewsItemParsed` gains:
 * extra properties are allowed when a value is assigned to a wider type, so the
 * check below has to compare the key unions in both directions.
 */
type SameKeys<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

const newsItemKeysMatch: SameKeys<keyof NewsItemParsed, keyof NewsItem> = true;

const pendingItem: NewsItem = {
  id: 'news_001',
  title: 'TypeScript 6.0 ships stable decorators',
  description: 'A short plain-text summary of the feed item.',
  originalUrl: 'https://example.com/posts/ts-6?utm_source=rss',
  canonicalUrl: 'https://example.com/posts/ts-6',
  fingerprint,
  sourceId: 'src_tsweekly',
  sourceName: 'TypeScript Weekly',
  category: 'frontend',
  tags: ['typescript', 'release'],
  publishedAt: '2026-12-01T09:00:00Z',
  collectedAt: '2026-12-10T06:00:00+00:00',
  status: 'pending_review',
};

describe('news item schema', () => {
  it('accepts a valid pending item and keeps it pending', () => {
    const parsed = newsItemSchema.parse(pendingItem);
    expect(parsed.status).toBe('pending_review');
    expect(parsed.canonicalUrl).toBe('https://example.com/posts/ts-6');
  });

  it('rejects an unknown status', () => {
    const result = newsItemSchema.safeParse({ ...pendingItem, status: 'live' });
    expect(result.success).toBe(false);
  });

  it('rejects an item without canonicalUrl', () => {
    const { canonicalUrl: _omitted, ...withoutCanonicalUrl } = pendingItem;
    const result = newsItemSchema.safeParse(withoutCanonicalUrl);
    expect(result.success).toBe(false);
    expect(result.error?.issues.some((issue) => issue.path.includes('canonicalUrl'))).toBe(true);
  });

  it('rejects a published item without a slug', () => {
    const result = newsItemSchema.safeParse({ ...pendingItem, status: 'published' });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['slug']);
  });

  it('accepts a published item with a slug', () => {
    const result = newsItemSchema.safeParse({
      ...pendingItem,
      status: 'published',
      slug: 'typescript-6-decorators',
      reviewedAt: '2026-12-10T08:00:00Z',
      reviewedBy: 'uid_admin',
    });
    expect(result.success).toBe(true);
  });

  it('rejects a description longer than 500 characters', () => {
    const result = newsItemSchema.safeParse({ ...pendingItem, description: 'x'.repeat(501) });
    expect(result.success).toBe(false);
  });

  it('rejects a canonicalUrl that is not a URL', () => {
    const result = newsItemSchema.safeParse({ ...pendingItem, canonicalUrl: 'not-a-url' });
    expect(result.success).toBe(false);
  });

  it('rejects an unknown category', () => {
    const result = newsItemSchema.safeParse({ ...pendingItem, category: 'design' });
    expect(result.success).toBe(false);
  });

  it('rejects a non-ISO publishedAt', () => {
    const result = newsItemSchema.safeParse({ ...pendingItem, publishedAt: '10/12/2026' });
    expect(result.success).toBe(false);
  });

  it('rejects a fingerprint that is not a lowercase hex sha256', () => {
    expect(newsItemSchema.safeParse({ ...pendingItem, fingerprint: 'ABC' }).success).toBe(false);
    expect(newsItemSchema.safeParse({ ...pendingItem, fingerprint: 'A'.repeat(64) }).success).toBe(
      false,
    );
  });

  it('accepts an http(s) or site-relative cover and rejects every other form', () => {
    const accepted = [
      'https://firebasestorage.googleapis.com/v0/b/x/o/news%2Fcovers%2Fnews_001%2Fcover.png?alt=media',
      '/covers/news_001/cover.png',
    ];
    const rejected = [
      '//evil.test/cover.png',
      'javascript:alert(1)',
      'data:image/png;base64,AAAA',
      'ftp://example.test/cover.png',
      '',
      '   ',
    ];

    for (const coverImage of accepted) {
      expect(newsItemSchema.safeParse({ ...pendingItem, coverImage }).success).toBe(true);
    }
    for (const coverImage of rejected) {
      expect(newsItemSchema.safeParse({ ...pendingItem, coverImage }).success).toBe(false);
    }
    // Optional: an item without a cover is still valid, so ingestion never has to set one.
    expect(newsItemSchema.safeParse(pendingItem).success).toBe(true);
  });

  it('strips unknown keys instead of accepting them', () => {
    const parsed = newsItemSchema.parse({ ...pendingItem, injected: 'value' });
    expect(Object.keys(parsed)).not.toContain('injected');
  });

  it('declares every status and category exactly once', () => {
    expect([...newsStatuses]).toEqual(['pending_review', 'approved', 'rejected', 'published']);
    expect(newsStatuses).toHaveLength(new Set(newsStatuses).size);
    expect(newsCategories).toHaveLength(10);
    expect(newsCategories).toHaveLength(new Set(newsCategories).size);
    expect(() => newsStatusSchema.parse('approved')).not.toThrow();
    expect(() => newsCategorySchema.parse('ai-ml')).not.toThrow();
  });

  it('exposes a reusable published-requires-slug rule', () => {
    expect(publishedRequiresSlug({ status: 'published', slug: 'a-slug' })).toBe(true);
    expect(publishedRequiresSlug({ status: 'published' })).toBe(false);
    expect(publishedRequiresSlug({ status: 'approved' })).toBe(true);
  });

  it('keeps the schema output and the §5 interface mutually assignable', () => {
    const parsed: NewsItemParsed = newsItemBaseSchema.parse(pendingItem);
    const asContract: NewsItem = parsed;
    const asSchemaInput: NewsItemInput = pendingItem;
    expect(asContract.id).toBe('news_001');
    expect(asSchemaInput.id).toBe('news_001');
    // Fails at compile time (newsItemKeysMatch above), not here, when the two shapes drift.
    expect(newsItemKeysMatch).toBe(true);
  });
});

describe('review event schema', () => {
  const event = {
    id: 'evt_001',
    newsItemId: 'news_001',
    action: 'approve' as const,
    actorUid: 'uid_admin',
    actorEmail: 'admin@example.com',
    at: '2026-12-10T08:00:00Z',
  };

  it('accepts a valid event and a changes map', () => {
    const parsed: ReviewEventParsed = reviewEventSchema.parse({
      ...event,
      note: 'good source',
      changes: { category: { before: 'other', after: 'frontend' } },
    });
    expect(parsed.action).toBe('approve');
    expect(parsed.changes?.category?.after).toBe('frontend');
  });

  it('rejects an unknown action', () => {
    expect(reviewEventSchema.safeParse({ ...event, action: 'archive' }).success).toBe(false);
  });

  it('rejects an actorEmail that is not an email', () => {
    expect(reviewEventSchema.safeParse({ ...event, actorEmail: 'admin' }).success).toBe(false);
  });
});

describe('news source schema', () => {
  it('accepts a valid source', () => {
    const parsed: NewsSourceParsed = newsSourceSchema.parse({
      id: 'src_tsweekly',
      name: 'TypeScript Weekly',
      feedUrl: 'https://example.com/feed.xml',
      enabled: true,
      categories: ['frontend', 'tools'],
      lastFetchedAt: '2026-12-10T06:00:00Z',
      lastStatus: 'ok',
    });
    expect(parsed.categories).toEqual(['frontend', 'tools']);
  });

  it('rejects a source without enabled and with a bad feedUrl', () => {
    expect(
      newsSourceSchema.safeParse({
        id: 'src_1',
        name: 'Broken',
        feedUrl: 'feed.xml',
        categories: ['backend'],
      }).success,
    ).toBe(false);
  });
});

describe('URL contracts are http(s) only', () => {
  // A bare `z.url()` accepts every one of these; they must not reach a rendered link
  // (docs/ARCHITECTURE.md §5). The accepts include the uppercase form on purpose.
  const NON_HTTP_URLS = [
    'javascript:alert(1)',
    'data:text/html;base64,PHNjcmlwdD4=',
    'file:///etc/passwd',
    'ftp://e.com/x',
  ];
  const HTTP_URLS = ['https://e.com/a', 'HTTPS://E.COM/A', 'http://e.com'];
  const newsUrlFields = ['originalUrl', 'canonicalUrl'] as const;

  const rejectedCases = newsUrlFields.flatMap((field) =>
    NON_HTTP_URLS.map((url) => [field, url] as const),
  );

  it.each(rejectedCases)('rejects %s = %s', (field, url) => {
    const result = newsItemSchema.safeParse({ ...pendingItem, [field]: url });
    expect(result.success).toBe(false);
    expect(result.error?.issues.some((issue) => issue.path.includes(field))).toBe(true);
  });

  it.each(HTTP_URLS)('accepts %s on both news URL fields', (url) => {
    for (const field of newsUrlFields) {
      expect(newsItemSchema.safeParse({ ...pendingItem, [field]: url }).success).toBe(true);
    }
  });

  it.each(NON_HTTP_URLS)('rejects a source feedUrl of %s', (url) => {
    const result = newsSourceSchema.safeParse({
      id: 'src_tsweekly',
      name: 'TypeScript Weekly',
      feedUrl: url,
      enabled: true,
      categories: ['frontend'],
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues.some((issue) => issue.path.includes('feedUrl'))).toBe(true);
  });
});

describe('admin claims schema', () => {
  it('accepts only the literal admin claim', () => {
    const parsed: AdminClaimsParsed = adminClaimsSchema.parse({ admin: true });
    expect(parsed.admin).toBe(true);
    expect(adminClaimsSchema.safeParse({ admin: false }).success).toBe(false);
    expect(adminClaimsSchema.safeParse({}).success).toBe(false);
  });
});
