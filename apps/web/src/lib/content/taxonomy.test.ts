import { describe, expect, it } from 'vitest';
import {
  blogCategories,
  blogTags,
  postsInCategory,
  postsWithTag,
  taxonomyHref,
  termSlug,
} from './taxonomy';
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

  it('gives a term with no ASCII left its own digest slug, not one shared fallback', () => {
    // `日本語`, `Русский` and `++` all fold away to nothing. One shared `term` segment
    // put three unrelated tags on one page labelled by a minority spelling; the digest
    // keeps the URL ASCII and the pages distinct.
    const translated = ['日本語', '中文', 'Русский', '++'].map((term) => termSlug(term));

    expect(new Set(translated).size).toBe(4);
    for (const slug of translated) expect(slug).toMatch(/^term-[0-9a-f]{6}$/);

    // Stable across calls, and already a slug, so a page can look the term up by URL.
    expect(termSlug('日本語')).toBe(termSlug('日本語'));
    expect(termSlug(termSlug('日本語'))).toBe(termSlug('日本語'));
  });

  it('folds whitespace before hashing a non-ASCII term, as the ASCII branch does (F19)', () => {
    // A stray space in a YAML tag is invisible on the page but used to produce a second
    // tag page with the same label, splitting the entries between them — while the ASCII
    // branch merges the same difference through `[^a-z0-9]+`. Measured before the fix:
    // `日本語` → term-77710a, `日本語 ` → term-d684a1, ` 日本語` → term-66dc3d.
    const variants = ['日本語', '日本語 ', ' 日本語', '日本語\t', '  日本語  '].map((term) =>
      termSlug(term),
    );

    expect(new Set(variants).size, variants.join(' ')).toBe(1);
    expect(variants[0]).toBe(termSlug('日本語'));

    // The ASCII half of the same rule, so the two branches cannot drift apart.
    expect(termSlug('AI  &  ML')).toBe(termSlug('AI & ML'));
    expect(termSlug('AI  &  ML')).toBe('ai-ml');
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
      { term: 'astro', slug: 'astro', href: '/blog/tags/astro', count: 2, variants: ['astro'] },
      {
        term: 'typescript',
        slug: 'typescript',
        href: '/blog/tags/typescript',
        count: 1,
        variants: ['typescript'],
      },
    ]);
  });

  it('counts an entry once even when it repeats a term', () => {
    // A tie between spellings resolves by code-unit order, so the capitalised one
    // becomes the label; the count still says "one entry", not "two tags".
    expect(blogTags([post('a', { tags: ['astro', 'Astro'] })])[0]).toEqual({
      term: 'Astro',
      slug: 'astro',
      href: '/blog/tags/astro',
      count: 1,
      variants: ['Astro', 'astro'],
    });
  });

  it('merges two spellings that slugify to the same segment', () => {
    // `C#` and `C++` both become `c`. Two routes with one path is a build error, so
    // they share a page and the more used spelling becomes its label.
    const term = blogTags([post('a', { tags: ['C++'] }), post('b', { tags: ['C#'] })])[0];

    expect(term).toEqual({
      term: 'C#',
      slug: 'c',
      href: '/blog/tags/c',
      count: 2,
      variants: ['C#', 'C++'],
    });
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
      {
        term: 'backend',
        slug: 'backend',
        href: '/blog/categories/backend',
        count: 1,
        variants: ['backend'],
      },
      {
        // The two spellings tie at one use each, so the label falls back to code-unit
        // order (capitals first) rather than the runtime's locale.
        term: 'Content Pipeline',
        slug: 'content-pipeline',
        href: '/blog/categories/content-pipeline',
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

describe('term pages', () => {
  it('builds every href through one builder, so a route and its links cannot drift', () => {
    expect(taxonomyHref('tags', 'astro')).toBe('/blog/tags/astro');
    expect(taxonomyHref('categories', 'content-pipeline')).toBe(
      '/blog/categories/content-pipeline',
    );
    // No trailing slash, per ADR-005.
    expect(blogTags([post('a', { tags: ['AI & ML'] })])[0]?.href).toBe('/blog/tags/ai-ml');
  });

  it('gives two same-day posts a stable order instead of getCollection order (T2)', () => {
    const sameDay = { tags: ['astro'], publishedAt: new Date('2026-05-01') };
    const forwards = [post('a', sameDay), post('b', sameDay)];
    const backwards = [post('b', sameDay), post('a', sameDay)];

    expect(postsWithTag(forwards, 'astro').map((entry) => entry.id)).toEqual(['a', 'b']);
    expect(postsWithTag(backwards, 'astro').map((entry) => entry.id)).toEqual(['a', 'b']);
    expect(postsInCategory(forwards, 'content').map((entry) => entry.id)).toEqual(['a', 'b']);
    expect(postsInCategory(backwards, 'content').map((entry) => entry.id)).toEqual(['a', 'b']);
  });

  it('returns the entry type it was given, so render() compiles on the result (T1)', () => {
    // The compile-time half of this test is its type annotation: `postsWithTag` used to
    // return `BlogEntryLike[]`, which is not assignable here — and a page handing the
    // result to `render()` failed `astro check` with ts(2769). Reverting the generic
    // makes this file stop compiling, which is the only way a runtime test can see it.
    interface CollectionEntryLike extends BlogEntryLike {
      readonly collection: 'blog';
      readonly body: string;
    }

    const entries: CollectionEntryLike[] = [
      { ...post('a', { tags: ['astro'] }), collection: 'blog', body: 'Body.' },
    ];

    const byTag: CollectionEntryLike[] = postsWithTag(entries, 'astro');
    const byCategory: CollectionEntryLike[] = postsInCategory(entries, 'content');

    expect(byTag).toEqual(entries);
    expect(byCategory).toEqual(entries);
    // Identity, not a copy: a page renders the entry object `getCollection` returned.
    expect(byTag[0]).toBe(entries[0]);
  });
});
