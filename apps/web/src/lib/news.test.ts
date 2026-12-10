import { describe, expect, it } from 'vitest';
import type { NewsItem } from '@profause-web/shared';
import { displaySummary, isPublicNewsItem, safeExternalUrl, selectPublicNews } from './news';
import { NEWS_FIXTURE } from '../data/news.fixture';

/**
 * P2-07 acceptance, at the level where it is decidable: which items may be shown,
 * and which values may become an `href`.
 *
 * The fixture deliberately carries every status and two unusable URLs, so these
 * tests have something to reject.
 */

function item(overrides: Partial<NewsItem>): NewsItem {
  return {
    id: 'news_x',
    title: 'Title',
    description: 'Description',
    originalUrl: 'https://example.com/a',
    canonicalUrl: 'https://example.com/a',
    fingerprint: 'a'.repeat(64),
    sourceId: 'src',
    sourceName: 'Source',
    category: 'backend',
    tags: [],
    publishedAt: '2026-12-01T00:00:00.000Z',
    collectedAt: '2026-12-01T00:00:00.000Z',
    status: 'pending_review',
    ...overrides,
  };
}

describe('public news selection', () => {
  it('shows approved and published items only', () => {
    expect(isPublicNewsItem(item({ status: 'approved' }))).toBe(true);
    expect(isPublicNewsItem(item({ status: 'published' }))).toBe(true);
    expect(isPublicNewsItem(item({ status: 'pending_review' }))).toBe(false);
    expect(isPublicNewsItem(item({ status: 'rejected' }))).toBe(false);
  });

  it('drops pending and rejected items from the fixture', () => {
    const selected = selectPublicNews(NEWS_FIXTURE);
    expect(selected.length).toBeGreaterThan(0);
    expect(selected.length).toBeLessThan(NEWS_FIXTURE.length);
    for (const entry of selected) {
      expect(['approved', 'published']).toContain(entry.status);
    }
    expect(selected.map((entry) => entry.id)).not.toContain('news_004');
    expect(selected.map((entry) => entry.id)).not.toContain('news_005');
  });

  it('orders by feed date, newest first, without mutating the input', () => {
    const input = [
      item({ id: 'old', status: 'published', publishedAt: '2026-01-01T00:00:00.000Z' }),
      item({ id: 'new', status: 'published', publishedAt: '2026-12-01T00:00:00.000Z' }),
      item({ id: 'mid', status: 'approved', publishedAt: '2026-06-01T00:00:00.000Z' }),
    ];
    const snapshot = input.map((entry) => entry.id);
    expect(selectPublicNews(input).map((entry) => entry.id)).toEqual(['new', 'mid', 'old']);
    expect(input.map((entry) => entry.id)).toEqual(snapshot);
  });

  it('uses the editor summary when there is one', () => {
    expect(displaySummary(item({ summary: '  Editor text  ' }))).toBe('Editor text');
    expect(displaySummary(item({ summary: '   ' }))).toBe('Description');
    expect(displaySummary(item({}))).toBe('Description');
  });
});

describe('outbound link safety', () => {
  it('accepts http and https', () => {
    expect(safeExternalUrl('https://example.com/a')).toBe('https://example.com/a');
    expect(safeExternalUrl('http://example.com/a?b=1')).toBe('http://example.com/a?b=1');
    expect(safeExternalUrl('  https://example.com/spaced  ')).toBe('https://example.com/spaced');
  });

  it('rejects everything that must not become an href', () => {
    for (const value of [
      'javascript:alert(1)',
      'JavaScript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'file:///etc/passwd',
      'ftp://example.com/a',
      '//evil.example/path',
      '/relative/path',
      'example.com/no-scheme',
      'https://user:pass@example.com/hidden-host',
      '',
      '   ',
      null,
      undefined,
    ]) {
      expect(safeExternalUrl(value), `${String(value)} must not become an href`).toBeNull();
    }
  });

  it('is what keeps the unusable fixture item from becoming a link', () => {
    const broken = NEWS_FIXTURE.find((entry) => entry.id === 'news_007');
    expect(broken).toBeDefined();
    expect(safeExternalUrl(broken?.originalUrl)).toBeNull();
    expect(safeExternalUrl(broken?.canonicalUrl)).toBeNull();
  });
});
