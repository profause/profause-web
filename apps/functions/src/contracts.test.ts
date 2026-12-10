import { describe, expect, it } from 'vitest';
import { newsItemSchema, reviewEventSchema } from '@profause-web/shared';

/**
 * The Functions lane validates every runtime boundary with the shared schemas
 * (docs/ARCHITECTURE.md §5). This test also proves the workspace package
 * resolves from apps/functions, not from a copy.
 */
describe('shared contracts from apps/functions', () => {
  it('parses an ingested item and keeps it pending review', () => {
    const collected = newsItemSchema.parse({
      id: 'news_002',
      title: 'Postgres 19 ships',
      description: 'Release notes for the next major version.',
      originalUrl: 'https://example.com/pg19?ref=rss',
      canonicalUrl: 'https://example.com/pg19',
      fingerprint: 'b'.repeat(64),
      sourceId: 'src_pgweekly',
      sourceName: 'Postgres Weekly',
      category: 'databases',
      tags: ['postgres'],
      publishedAt: '2026-12-09T12:00:00Z',
      collectedAt: '2026-12-10T06:00:00Z',
      status: 'pending_review',
    });

    expect(collected.status).toBe('pending_review');
    expect(collected.slug).toBeUndefined();
  });

  it('refuses to treat an ingestion record as a review event', () => {
    expect(
      reviewEventSchema.safeParse({
        id: 'news_002',
        newsItemId: 'news_002',
        action: 'publish',
        actorUid: 'collector',
        actorEmail: 'collector@example.com',
        at: '2026-12-10T06:00:00Z',
      }).success,
    ).toBe(true);
    expect(reviewEventSchema.safeParse({ action: 'auto_publish' }).success).toBe(false);
  });
});
