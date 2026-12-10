import { describe, expect, it } from 'vitest';
import { newsItemSchema, type NewsItem, type NewsItemParsed } from '@profause-web/shared';

/**
 * Proves `apps/web` consumes the shared contracts through the workspace package
 * (`exports` map, types and values) rather than a local copy, so Phase 2–4 can
 * import `NewsItem` from `@profause-web/shared` and get the same schema the
 * Functions lane validates with (docs/ARCHITECTURE.md §5).
 */
function label(item: NewsItem): string {
  return `${item.sourceName}: ${item.title}`;
}

describe('shared contracts from apps/web', () => {
  it('parses a pending item with the published schema', () => {
    // `NewsItemParsed` is the schema output type: zod marks optional keys as
    // `string | undefined`, which `exactOptionalPropertyTypes` (Astro's strict
    // preset) does not accept where `NewsItem` declares `slug?: string`.
    const parsed: NewsItemParsed = newsItemSchema.parse({
      id: 'news_001',
      title: 'Astro 7.5 ships',
      description: 'Static output, view transitions and a smaller bundle.',
      originalUrl: 'https://example.com/astro?utm_source=rss',
      canonicalUrl: 'https://example.com/astro',
      fingerprint: 'a'.repeat(64),
      sourceId: 'src_astro',
      sourceName: 'Astro Blog',
      category: 'frontend',
      tags: ['astro', 'static'],
      publishedAt: '2026-12-09T10:00:00Z',
      collectedAt: '2026-12-10T06:00:00Z',
      status: 'pending_review',
    });

    expect(parsed.status).toBe('pending_review');
    expect(parsed.slug).toBeUndefined();
  });

  it('accepts a stored item typed with the published NewsItem interface', () => {
    expect(
      label({
        id: 'news_002',
        title: 'Firestore rules ship',
        description: 'Deny-by-default rules with emulator tests.',
        originalUrl: 'https://example.com/rules',
        canonicalUrl: 'https://example.com/rules',
        fingerprint: 'b'.repeat(64),
        sourceId: 'src_firebase',
        sourceName: 'Firebase Blog',
        category: 'backend',
        tags: ['firestore'],
        publishedAt: '2026-12-09T10:00:00Z',
        collectedAt: '2026-12-10T06:00:00Z',
        status: 'published',
        slug: 'firestore-rules-ship',
      }),
    ).toBe('Firebase Blog: Firestore rules ship');
  });

  it('rejects a record the Functions lane could not have produced', () => {
    const result = newsItemSchema.safeParse({
      id: 'news_001',
      title: 'Missing canonical url',
      originalUrl: 'https://example.com/astro',
      sourceId: 'src_astro',
      sourceName: 'Astro Blog',
      collectedAt: '2026-12-10T06:00:00Z',
      status: 'pending_review',
    });

    expect(result.success).toBe(false);
  });

  it('requires a slug once an item is published', () => {
    const result = newsItemSchema.safeParse({
      id: 'news_003',
      title: 'Published without a slug',
      description: 'The refinement in docs/ARCHITECTURE.md §5 invariant 3.',
      originalUrl: 'https://example.com/no-slug',
      canonicalUrl: 'https://example.com/no-slug',
      fingerprint: 'c'.repeat(64),
      sourceId: 'src_firebase',
      sourceName: 'Firebase Blog',
      category: 'backend',
      tags: [],
      publishedAt: '2026-12-09T10:00:00Z',
      collectedAt: '2026-12-10T06:00:00Z',
      status: 'published',
    });

    expect(result.success).toBe(false);
  });
});
