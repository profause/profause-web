import type { NewsItem } from '@profause-web/shared';

/**
 * Fixture news items (P2-07).
 *
 * The public news pages are driven by this fixture until ADR-002 is decided (the
 * build-time snapshot of `published` items, Phase 5 / L5). It deliberately contains
 * every status, items with no editor summary, and one item whose URL is not
 * `http(s)`, so the page-level filters have something to reject: a fixture of only
 * published, well-formed items proves nothing about the filter.
 *
 * Delete this file when the snapshot lands; `src/lib/news.ts` is what the page keeps.
 */
const base = {
  sourceId: 'src_fixture',
  collectedAt: '2026-12-09T06:00:00.000Z',
  tags: [],
} as const;

export const NEWS_FIXTURE: readonly NewsItem[] = [
  {
    ...base,
    id: 'news_001',
    title: 'Astro 7.5 ships a smaller static output',
    description:
      'The 7.5 release trims the client runtime and makes view transitions the default for static sites.',
    originalUrl: 'https://astro.build/blog/astro-750/?utm_source=rss&utm_medium=feed',
    canonicalUrl: 'https://astro.build/blog/astro-750',
    fingerprint: '1'.repeat(64),
    sourceName: 'Astro Blog',
    category: 'frontend',
    tags: ['astro', 'static-site'],
    publishedAt: '2026-12-08T09:00:00.000Z',
    status: 'published',
    slug: 'astro-750',
    summary: 'A smaller runtime and default view transitions for static output.',
  },
  {
    ...base,
    id: 'news_002',
    title: 'Postgres 19 makes logical replication bidirectional',
    description:
      'The new subscription mode allows writes on both sides of a logical replica with conflict detection.',
    originalUrl: 'https://www.postgresql.org/about/news/postgresql-19-released/',
    canonicalUrl: 'https://www.postgresql.org/about/news/postgresql-19-released',
    fingerprint: '2'.repeat(64),
    sourceName: 'PostgreSQL News',
    category: 'databases',
    tags: ['postgres', 'replication'],
    publishedAt: '2026-12-05T15:30:00.000Z',
    status: 'approved',
    slug: 'postgres-19',
  },
  {
    ...base,
    id: 'news_003',
    title: 'A practical guide to HTTP cache partitioning',
    description: 'Why your CDN cache hit rate dropped after the browser shipped double-keying.',
    originalUrl: 'https://web.dev/articles/http-cache-partitioning',
    canonicalUrl: 'https://web.dev/articles/http-cache-partitioning',
    fingerprint: '3'.repeat(64),
    sourceName: 'web.dev',
    category: 'frontend',
    tags: ['performance', 'caching'],
    publishedAt: '2026-11-30T08:00:00.000Z',
    status: 'published',
    slug: 'http-cache-partitioning',
  },
  {
    ...base,
    id: 'news_004',
    title: 'Firestore adds native vector search',
    description:
      'K-nearest-neighbour queries are available on composite indexes without a third party.',
    originalUrl: 'https://firebase.blog/posts/2026/11/firestore-vector-search/',
    canonicalUrl: 'https://firebase.blog/posts/2026/11/firestore-vector-search',
    fingerprint: '4'.repeat(64),
    sourceName: 'Firebase Blog',
    category: 'databases',
    tags: ['firestore', 'search'],
    publishedAt: '2026-11-24T17:00:00.000Z',
    status: 'pending_review',
  },
  {
    ...base,
    id: 'news_005',
    title: 'Ten secrets of senior engineers (sponsored)',
    description: 'A content-farm listicle that slipped into the feed.',
    originalUrl: 'https://spam.example/articles/ten-secrets',
    canonicalUrl: 'https://spam.example/articles/ten-secrets',
    fingerprint: '5'.repeat(64),
    sourceName: 'Feed Spam Weekly',
    category: 'other',
    tags: [],
    publishedAt: '2026-11-20T10:00:00.000Z',
    status: 'rejected',
  },
  {
    ...base,
    id: 'news_007',
    title: 'A feed whose links are both unusable',
    description:
      'Both the feed URL and the canonical URL fail the http(s) check, so the title must render as text.',
    originalUrl: 'data:text/html,<script>alert(1)</script>',
    canonicalUrl: 'javascript:void(0)',
    fingerprint: '7'.repeat(64),
    sourceName: 'Broken Feed',
    category: 'security',
    tags: [],
    publishedAt: '2026-11-08T09:00:00.000Z',
    status: 'published',
    slug: 'unusable-links',
  },
  {
    ...base,
    id: 'news_006',
    title: 'Reading a stack trace is a skill you can practise',
    description: 'A debugging walkthrough that starts at the frame boundary and never guesses.',
    // Not http(s): the page must render the text without making it a link.
    originalUrl: 'javascript:alert(1)',
    canonicalUrl: 'https://example.com/stack-traces',
    fingerprint: '6'.repeat(64),
    sourceName: 'Example Engineering',
    category: 'architecture',
    tags: ['debugging'],
    publishedAt: '2026-11-12T12:00:00.000Z',
    status: 'published',
    slug: 'reading-a-stack-trace',
  },
];
