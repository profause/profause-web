import { describe, expect, it } from 'vitest';
import {
  adjacentPosts,
  allPosts,
  featuredProjects,
  publishedPosts,
  publishedProjects,
  relatedPosts,
} from './posts';
import type { BlogData, BlogEntryLike, ProjectData, ProjectEntryLike } from './types';

let sequence = 0;

function post(id: string, data: Partial<BlogData> = {}): BlogEntryLike {
  sequence += 1;

  return {
    id,
    body: undefined,
    data: {
      title: `Post ${id}`,
      description: 'A description',
      publishedAt: new Date(Date.UTC(2026, 0, sequence)),
      author: 'profause',
      tags: [],
      category: 'content',
      draft: false,
      ...data,
    },
  };
}

function project(id: string, data: Partial<ProjectData> = {}): ProjectEntryLike {
  return {
    id,
    body: undefined,
    data: {
      title: `Project ${id}`,
      summary: 'A summary',
      stack: ['TypeScript'],
      startDate: new Date('2026-01-01'),
      featured: false,
      draft: false,
      ...data,
    },
  };
}

function ids(entries: readonly { id: string }[]): string[] {
  return entries.map((entry) => entry.id);
}

describe('publishedPosts', () => {
  it('drops drafts and orders newest first', () => {
    const entries = [
      post('older', { publishedAt: new Date('2026-01-01') }),
      post('draft', { publishedAt: new Date('2026-06-01'), draft: true }),
      post('newer', { publishedAt: new Date('2026-05-01') }),
    ];

    expect(ids(publishedPosts(entries))).toEqual(['newer', 'older']);
  });

  it('breaks a same-day tie by id so two builds agree', () => {
    const sameDay = { publishedAt: new Date('2026-03-02') };
    const entries = [post('b', sameDay), post('c', sameDay), post('a', sameDay)];

    expect(ids(publishedPosts(entries))).toEqual(['a', 'b', 'c']);
  });

  it('does not mutate the input order', () => {
    const entries = [
      post('first', { publishedAt: new Date('2026-01-01') }),
      post('second', { publishedAt: new Date('2026-02-01') }),
    ];

    publishedPosts(entries);

    expect(ids(entries)).toEqual(['first', 'second']);
  });

  it('returns an empty list when every entry is a draft', () => {
    expect(publishedPosts([post('only', { draft: true })])).toEqual([]);
  });

  it('keeps drafts in allPosts, which is what the draft-aware view needs', () => {
    expect(ids(allPosts([post('pub'), post('draft', { draft: true })]))).toHaveLength(2);
  });
});

describe('publishedProjects', () => {
  it('puts featured projects first, then the most recent', () => {
    const entries = [
      project('finished-old', {
        startDate: new Date('2025-01-01'),
        endDate: new Date('2025-06-01'),
      }),
      project('featured', { featured: true, startDate: new Date('2024-01-01') }),
      project('finished-new', {
        startDate: new Date('2026-01-01'),
        endDate: new Date('2026-02-01'),
      }),
    ];

    expect(ids(publishedProjects(entries))).toEqual(['featured', 'finished-new', 'finished-old']);
  });

  it('treats an ongoing project as the most recent of its group', () => {
    const entries = [
      project('finished', { startDate: new Date('2025-01-01'), endDate: new Date('2025-02-01') }),
      project('ongoing', { startDate: new Date('2025-01-01') }),
    ];

    expect(ids(publishedProjects(entries))).toEqual(['ongoing', 'finished']);
  });

  it('drops drafts, including a featured draft', () => {
    const entries = [project('visible'), project('draft', { featured: true, draft: true })];

    expect(ids(publishedProjects(entries))).toEqual(['visible']);
    expect(ids(featuredProjects(entries))).toEqual([]);
  });
});

describe('relatedPosts', () => {
  const entry = post('source', {
    publishedAt: new Date('2026-05-01'),
    tags: ['astro', 'typescript'],
    category: 'tooling',
  });

  it('ranks a shared tag above a shared category', () => {
    const entries = [
      entry,
      post('same-category', { category: 'tooling', publishedAt: new Date('2026-06-01') }),
      post('two-tags', { tags: ['astro', 'typescript'], category: 'content' }),
      post('one-tag', { tags: ['astro'], category: 'content' }),
    ];

    expect(ids(relatedPosts(entry, entries))).toEqual(['two-tags', 'one-tag', 'same-category']);
  });

  it('never returns the entry itself or a draft', () => {
    const entries = [
      entry,
      post('draft-twin', { tags: ['astro', 'typescript'], draft: true }),
      post('unrelated', { tags: ['cooking'], category: 'content' }),
    ];

    expect(relatedPosts(entry, entries)).toEqual([]);
  });

  it('returns nothing rather than padding with unrelated posts', () => {
    const entries = [
      entry,
      post('other-a', { tags: ['cooking'], category: 'content' }),
      post('other-b', { tags: ['gardening'], category: 'content' }),
    ];

    expect(relatedPosts(entry, entries)).toEqual([]);
  });

  it('honours the limit and breaks ties deterministically', () => {
    // Same day and same score, so only the id tiebreak can order them — the point
    // being that two builds do not disagree because getCollection's order changed.
    const sameDay = { tags: ['astro'], publishedAt: new Date('2026-04-01') };
    const entries = [entry, post('b', sameDay), post('a', sameDay), post('c', sameDay)];

    expect(ids(relatedPosts(entry, entries, { limit: 2 }))).toEqual(['a', 'b']);
  });

  it('rejects a limit that is not a positive integer (nit)', () => {
    // `0` used to return an empty list, which renders as "nothing in common" — the
    // opposite of what a broken caller meant.
    const entries = [entry, post('twin', { tags: ['astro'] })];

    for (const limit of [0, -1, 1.5, Number.NaN]) {
      expect(() => relatedPosts(entry, entries, { limit }), String(limit)).toThrow(
        /limit must be a positive integer/,
      );
    }
  });
});

describe('adjacentPosts', () => {
  it('points previous at the older article and next at the newer one', () => {
    const entries = [
      post('oldest', { publishedAt: new Date('2026-01-01') }),
      post('middle', { publishedAt: new Date('2026-02-01') }),
      post('newest', { publishedAt: new Date('2026-03-01') }),
      post('draft', { publishedAt: new Date('2026-04-01'), draft: true }),
    ];

    const middle = adjacentPosts(entries[1] as BlogEntryLike, entries);

    expect(middle.previous?.id).toBe('oldest');
    expect(middle.next?.id).toBe('newest');

    const oldest = adjacentPosts(entries[0] as BlogEntryLike, entries);
    expect(oldest.previous).toBeUndefined();
    expect(oldest.next?.id).toBe('middle');
  });

  it('returns nothing for an entry that is not published', () => {
    const draft = post('draft', { draft: true });
    const entries = [post('pub'), draft];

    expect(adjacentPosts(draft, entries)).toEqual({ previous: undefined, next: undefined });
  });
});
