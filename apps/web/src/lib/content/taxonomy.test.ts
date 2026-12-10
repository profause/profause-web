import { describe, expect, it } from 'vitest';
import { blogCategories, blogTags, postsInCategory, postsWithTag, termSlug } from './taxonomy';
import type { BlogData, BlogEntryLike } from './types';

function post(id: string, data: Partial<BlogData> = {}): BlogEntryLike {
  return {
    id,
    body: undefined,
    data: {
      title: `Post ${id}`,
      description: 'A description',
      publishedAt: new Date('2026-01-01'),
      author: 'profause',
      tags: [],
      category: 'content',
      draft: false,
      ...data,
    },
  };
}

describe('termSlug', () => {
  it('lowercases and joins words with single dashes', () => {
    expect(termSlug('AI & ML')).toBe('ai-ml');
    expect(termSlug('Content Pipeline')).toBe('content-pipeline');
    expect(termSlug('  spaced   out  ')).toBe('spaced-out');
  });

  it('strips punctuation but keeps the word it belonged to', () => {
    expect(termSlug('C#')).toBe('c');
    expect(termSlug('C++')).toBe('c');
    expect(termSlug('node.js')).toBe('node-js');
  });

  it('folds accents instead of dropping the letter', () => {
    expect(termSlug('déjà vu')).toBe('deja-vu');
    expect(termSlug('Über')).toBe('uber');
  });

  it('never returns an empty segment, so the term stays reachable', () => {
    expect(termSlug('++')).toBe('term');
    expect(termSlug('???')).toBe('term');
    expect(termSlug('')).toBe('term');
  });
});

describe('blogTags', () => {
  it('counts published usage and sorts alphabetically', () => {
    const entries = [
      post('a', { tags: ['astro', 'typescript'] }),
      post('b', { tags: ['astro'] }),
      post('draft', { tags: ['astro', 'unused'], draft: true }),
    ];

    expect(blogTags(entries)).toEqual([
      { term: 'astro', slug: 'astro', count: 2, variants: ['astro'] },
      { term: 'typescript', slug: 'typescript', count: 1, variants: ['typescript'] },
    ]);
  });

  it('counts an entry once even when it repeats a term', () => {
    // A tie between spellings resolves by code-unit order, so the capitalised one
    // becomes the label; the count still says "one entry", not "two tags".
    expect(blogTags([post('a', { tags: ['astro', 'Astro'] })])[0]).toEqual({
      term: 'Astro',
      slug: 'astro',
      count: 1,
      variants: ['Astro', 'astro'],
    });
  });

  it('merges two spellings that slugify to the same segment', () => {
    // `C#` and `C++` both become `c`. Two routes with one path is a build error, so
    // they share a page and the more used spelling becomes its label.
    const term = blogTags([post('a', { tags: ['C++'] }), post('b', { tags: ['C#'] })])[0];

    expect(term).toEqual({ term: 'C#', slug: 'c', count: 2, variants: ['C#', 'C++'] });
  });

  it('returns an empty list when nothing is published', () => {
    expect(blogTags([post('draft', { tags: ['astro'], draft: true })])).toEqual([]);
  });
});

describe('blogCategories', () => {
  it('lists categories with counts, and a two-word category gets one slug', () => {
    const entries = [
      post('a', { category: 'Content Pipeline' }),
      post('b', { category: 'content-pipeline' }),
      post('c', { category: 'backend' }),
    ];

    expect(blogCategories(entries)).toEqual([
      { term: 'backend', slug: 'backend', count: 1, variants: ['backend'] },
      {
        // The two spellings tie at one use each, so the label falls back to code-unit
        // order (capitals first) rather than the runtime's locale.
        term: 'Content Pipeline',
        slug: 'content-pipeline',
        count: 2,
        variants: ['Content Pipeline', 'content-pipeline'],
      },
    ]);
  });
});

describe('postsWithTag and postsInCategory', () => {
  const entries = [
    post('newer', { tags: ['AI & ML'], category: 'backend', publishedAt: new Date('2026-05-01') }),
    post('older', { tags: ['ai-ml'], category: 'content', publishedAt: new Date('2026-01-01') }),
    post('draft', { tags: ['AI & ML'], draft: true, publishedAt: new Date('2026-06-01') }),
  ];

  it('finds entries by slug, newest first, drafts excluded', () => {
    expect(postsWithTag(entries, 'ai-ml').map((entry) => entry.id)).toEqual(['newer', 'older']);
    // The slug is derived, so an authored spelling also works as input.
    expect(postsWithTag(entries, 'AI & ML').map((entry) => entry.id)).toEqual(['newer', 'older']);
  });

  it('returns an empty list for an unknown term instead of throwing', () => {
    expect(postsWithTag(entries, 'nothing')).toEqual([]);
    expect(postsInCategory(entries, 'nothing')).toEqual([]);
  });

  it('filters categories by slug too', () => {
    expect(postsInCategory(entries, 'backend').map((entry) => entry.id)).toEqual(['newer']);
  });
});
