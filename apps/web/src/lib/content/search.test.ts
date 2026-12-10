import { describe, expect, it } from 'vitest';
import {
  MAX_INDEXED_BODY,
  buildSearchIndex,
  searchIndex,
  type SearchIndex,
  type SearchResponse,
} from './search';
import type { BlogData, BlogEntryLike, ProjectData, ProjectEntryLike } from './types';

/**
 * Search is the one helper whose output a reader sees as a ranked list, so the tests
 * below are about ranking as much as matching: a query that returns the right documents
 * in the wrong order is a worse answer than the same query returning two.
 */

function post(id: string, data: Partial<BlogData> = {}, body = ''): BlogEntryLike {
  return {
    id,
    body,
    data: {
      title: id,
      description: `${id} summary`,
      publishedAt: new Date('2026-11-01T00:00:00Z'),
      author: 'profause',
      tags: [],
      category: 'content',
      draft: false,
      ...data,
    },
  };
}

function project(id: string, data: Partial<ProjectData> = {}, body = ''): ProjectEntryLike {
  return {
    id,
    body,
    data: {
      title: id,
      summary: `${id} summary`,
      stack: ['Astro'],
      startDate: new Date('2026-11-01T00:00:00Z'),
      featured: false,
      draft: false,
      ...data,
    },
  };
}

function titles(response: SearchResponse): string[] {
  return response.results.map((result) => result.title);
}

const index = buildSearchIndex({
  posts: [
    post('dedupe', {
      title: 'Dedupe keys that survive the feed',
      description: 'Canonical URLs and a hash.',
      tags: ['firestore', 'rss'],
    }),
    post('frontmatter', {
      title: 'Make bad frontmatter break the build',
      description: 'A date that does not exist.',
      tags: ['yaml'],
    }),
    post('cafe', {
      title: 'Déjà vu in the feed',
      description: 'Accents, folded.',
      tags: ['café'],
    }),
    post('draft-post', { title: 'Unpublished secret', draft: true, tags: ['firestore'] }),
  ],
  projects: [
    project('review-desk', {
      title: 'Review desk',
      summary: 'Scheduled ingestion and an approval queue.',
      stack: ['TypeScript', 'Cloud Functions'],
    }),
    project('draft-project', { title: 'Draft project', draft: true }),
  ],
});

describe('buildSearchIndex', () => {
  it('indexes published entries of both kinds and nothing else', () => {
    // Drafts are filtered at the index boundary, not by the caller: `getCollection`
    // returns them, and an index the browser receives is a page for a draft's purposes.
    expect(index.documents.map((document) => document.title)).toEqual([
      'Dedupe keys that survive the feed',
      'Déjà vu in the feed',
      'Make bad frontmatter break the build',
      'Review desk',
    ]);
  });

  it('gives each document the route its page is built at', () => {
    const byHref = Object.fromEntries(
      index.documents.map((document) => [document.href, document.kind]),
    );

    expect(byHref).toMatchObject({
      '/blog/dedupe': 'article',
      '/projects/review-desk': 'project',
    });
  });

  it('keeps fenced code out of the body it stores', () => {
    // Code is where function names and constants live; matching them would return an
    // article for a query about an identifier it merely quotes, and the payload would
    // carry the listing. The prose around the fence is what is indexed.
    const withCode = buildSearchIndex({
      posts: [
        post(
          'code',
          { title: 'A listing' },
          'prose about a feed\n\n```ts\nconst canaryIdentifier = 1;\n```\n',
        ),
      ],
      projects: [],
    });

    expect(withCode.documents[0]?.body).toBe('prose about a feed');
    expect(searchIndex(withCode, 'canaryIdentifier').results).toEqual([]);
    expect(titles(searchIndex(withCode, 'prose'))).toEqual(['A listing']);
  });

  it('inherits the fence rule for a CRLF entry, so its code stays out of the index (F22)', () => {
    // The index stores `splitFencedCode(body).prose`, so the splitter's line-ending bug
    // was this module's bug too: measured at d4c15d7, a CRLF entry stored its whole
    // listing as prose — the index matched `secretTokenAlpha` and spent the body cap on
    // code. This row asserts the stored body rather than the splitter, because the point
    // is that the second consumer inherited the fix instead of needing its own.
    const crlf = buildSearchIndex({
      posts: [
        post(
          'crlf',
          { title: 'A listing written on Windows' },
          'prose before the listing\r\n\r\n```ts\r\nsecretTokenAlpha() and secretTokenBeta()\r\n```\r\n\r\nprose after the listing\r\n',
        ),
      ],
      projects: [],
    });
    const body = crlf.documents[0]?.body ?? '';

    expect(body).toBe('prose before the listing prose after the listing');
    expect(body).not.toContain('secretTokenAlpha');
    expect(searchIndex(crlf, 'secretTokenAlpha').results).toEqual([]);
    expect(titles(searchIndex(crlf, 'listing'))).toEqual(['A listing written on Windows']);
  });

  it('caps the body it stores and says which cost that is', () => {
    // Measured: 15 kB of JSON for the five shipped entries, so an uncapped body grows the
    // payload linearly. The cap is a documented limit, not an accident — a term that
    // appears only past it is genuinely not found, which is why the test asserts both
    // halves rather than only the size.
    const filler = Array.from({ length: 900 }, (_, index) => `word${index}`).join(' ');
    const capped = buildSearchIndex({
      posts: [
        post('long', { title: 'A long piece' }, `${filler} endingcanary lastword`),
        post('short', { title: 'A short piece' }, 'shortcanary here'),
      ],
      projects: [],
    });

    const body = capped.documents.find((document) => document.href === '/blog/long')?.body ?? '';

    expect(body.length).toBeLessThanOrEqual(MAX_INDEXED_BODY);
    expect(searchIndex(capped, 'shortcanary').results.map((result) => result.href)).toEqual([
      '/blog/short',
    ]);
    expect(searchIndex(capped, 'endingcanary').results).toEqual([]);
    // The first words of the same article are still indexed, so the cap removes the tail
    // rather than the document.
    expect(searchIndex(capped, 'word1').results.map((result) => result.href)).toEqual([
      '/blog/long',
    ]);
  });

  it('caps a body with no space in it, and keeps its last character (F25)', () => {
    // `slice(0, prose.lastIndexOf(' ', MAX_INDEXED_BODY))` fails open here: with no space
    // to cut at, `lastIndexOf` returns -1 and `slice(0, -1)` stores everything but the
    // final character — measured, 5000 characters in and 4999 stored, over the cap. The
    // case matters because it is the one the cap exists for: CJK prose has no spaces, and
    // `reading-time.ts` documents that same shape as a known limit of the word counter.
    const spaceless = '漢'.repeat(5000);
    const built = buildSearchIndex({
      posts: [post('spaceless', { title: 'A long CJK piece' }, spaceless)],
      projects: [],
    });
    const body = built.documents[0]?.body ?? '';

    expect(spaceless.length).toBe(5000);
    expect(body.length).toBeLessThanOrEqual(MAX_INDEXED_BODY);
    expect(body.length).toBe(MAX_INDEXED_BODY);
    // The stored text is a prefix of the source, not the source minus its last character.
    expect(body).toBe(spaceless.slice(0, MAX_INDEXED_BODY));

    // The word-boundary cut still wins when there is a boundary to use, so the fix did
    // not turn the cap into a character slice for ordinary prose.
    const spaced = buildSearchIndex({
      posts: [post('spaced', { title: 'A long English piece' }, `${'word '.repeat(1200)}tail`)],
      projects: [],
    });
    const spacedBody = spaced.documents[0]?.body ?? '';

    expect(spacedBody.length).toBeLessThanOrEqual(MAX_INDEXED_BODY);
    expect(spacedBody.endsWith(' ')).toBe(false);
    expect(spacedBody.endsWith('word')).toBe(true);
  });

  it('matches inside words, so CJK stays findable (F26)', () => {
    // Substring matching is intended, not an oversight: the fold leaves CJK as one run
    // with no boundaries, so a prefix or word-anchored rule would make `本語` unfindable
    // inside `日本語`. Both halves are pinned here — the deliberate cost, and the case
    // that justifies it — so a later move to prefix matching has to change this row.
    const inside = buildSearchIndex({
      posts: [post('atlas', { title: 'Maps' }, 'a body about cartography')],
      projects: [],
    });

    expect(titles(searchIndex(inside, 'art'))).toEqual(['Maps']);
    expect(titles(searchIndex(inside, 'tog'))).toEqual(['Maps']);

    // One character matches, and returns ranked results rather than nothing: that is the
    // first-keystroke case the caller answers with a `limit` and the announced total.
    expect(titles(searchIndex(inside, 'a'))).toEqual(['Maps']);

    const japanese = buildSearchIndex({
      posts: [post('jp', { title: '日本語' }, '日本語の本文')],
      projects: [],
    });

    expect(titles(searchIndex(japanese, '本語'))).toEqual(['日本語']);
    expect(titles(searchIndex(japanese, '語の'))).toEqual(['日本語']);
  });

  it('scores a repeated word once, so repetition cannot reorder results (F27)', () => {
    // The score adds a weight per token occurrence, so `astro astro` used to score double:
    // measured before the dedupe, one document read 13, 26 and 39 for the three queries
    // below. A reader repeating a word has not asked a different question.
    const one = buildSearchIndex({
      posts: [post('note', { title: 'Astro note', description: 'An Astro summary' }, '')],
      projects: [],
    });

    const scoreOf = (query: string): number => searchIndex(one, query).results[0]?.score ?? 0;

    expect(scoreOf('astro')).toBe(scoreOf('astro astro'));
    expect(scoreOf('astro')).toBe(scoreOf('astro ASTRO astro'));
    expect(scoreOf('astro')).toBeGreaterThan(0);
  });

  it('is byte-identical for the same entries in a different order', () => {
    // The index is served as a static payload: an unstable order would look like a
    // change to every client on every build.
    const reversed = buildSearchIndex({
      posts: [post('b', { title: 'B' }), post('a', { title: 'A' })],
      projects: [],
    });
    const forwards = buildSearchIndex({
      posts: [post('a', { title: 'A' }), post('b', { title: 'B' })],
      projects: [],
    });

    expect(JSON.stringify(reversed)).toBe(JSON.stringify(forwards));
  });
});

describe('searchIndex', () => {
  it('returns nothing for an empty or whitespace-only query', () => {
    // The alternative — returning every document — makes a focused combobox list the
    // whole site and answers a question nobody asked.
    for (const query of ['', '   ', '\t\n']) {
      expect(searchIndex(index, query).results, JSON.stringify(query)).toEqual([]);
    }
  });

  it('returns nothing for a query that matches nothing', () => {
    expect(searchIndex(index, 'kubernetes').results).toEqual([]);
    expect(searchIndex(index, 'astro kubernetes').results).toEqual([]);
  });

  it('is case- and accent-insensitive, and matches the folded tag too', () => {
    expect(titles(searchIndex(index, 'DEJA'))).toEqual(['Déjà vu in the feed']);
    expect(titles(searchIndex(index, 'déjà'))).toEqual(['Déjà vu in the feed']);
    expect(titles(searchIndex(index, 'cafe'))).toEqual(['Déjà vu in the feed']);
    expect(titles(searchIndex(index, 'CAFÉ'))).toEqual(['Déjà vu in the feed']);
  });

  it('treats a multi-token query as a conjunction', () => {
    // "firestore rss" matches one article; "firestore approval" matches none, because no
    // single document mentions both — the alternative returns everything that mentions
    // either, which reads as a search that ignores half the query.
    expect(titles(searchIndex(index, 'firestore rss'))).toEqual([
      'Dedupe keys that survive the feed',
    ]);
    expect(searchIndex(index, 'firestore approval').results).toEqual([]);
  });

  it('ranks a title hit above a body hit', () => {
    const ranked = buildSearchIndex({
      posts: [
        post('mention', { title: 'A general piece' }, 'This article mentions caching once.'),
        post('about', { title: 'Caching in practice' }, 'Unrelated body.'),
      ],
      projects: [],
    });

    expect(titles(searchIndex(ranked, 'caching'))).toEqual([
      'Caching in practice',
      'A general piece',
    ]);
    expect(searchIndex(ranked, 'caching').results[0]?.score).toBeGreaterThan(
      searchIndex(ranked, 'caching').results[1]?.score ?? 0,
    );
  });

  it('ranks a project by its stack as well as its title', () => {
    expect(titles(searchIndex(index, 'cloud functions'))).toEqual(['Review desk']);
    expect(titles(searchIndex(index, 'review'))).toEqual(['Review desk']);
  });

  it('applies the limit after ranking, and rejects a limit that is not a positive integer', () => {
    const many = buildSearchIndex({
      posts: Array.from({ length: 5 }, (_, position) =>
        post(`post-${position}`, { title: `Astro note ${position}` }),
      ),
      projects: [],
    });

    expect(searchIndex(many, 'astro').results).toHaveLength(5);
    expect(searchIndex(many, 'astro', { limit: 2 }).results).toHaveLength(2);
    expect(titles(searchIndex(many, 'astro', { limit: 2 }))).toEqual([
      'Astro note 0',
      'Astro note 1',
    ]);

    for (const limit of [0, -1, 1.5, Number.NaN]) {
      expect(() => searchIndex(many, 'astro', { limit })).toThrow(
        `limit must be a positive integer, received ${String(limit)}`,
      );
    }
  });

  it('reports how many matched as well as how many are shown (F28)', () => {
    // The combobox announces the size of the answer, so the number has to come from the
    // module: `results.length` is the page, and the two differ exactly when the limit
    // binds — the first-keystroke case, where one character matches most of the site.
    const twelve = buildSearchIndex({
      posts: Array.from({ length: 12 }, (_, position) =>
        post(`post-${position}`, { title: `Astro note ${String(position).padStart(2, '0')}` }),
      ),
      projects: [],
    });

    const capped = searchIndex(twelve, 'astro');

    expect(capped.total).toBe(12);
    expect(capped.results).toHaveLength(10);
    // Row (a) is the one the control below breaks: `total` must not be the shown count.
    expect(capped.results.length).not.toBe(capped.total);

    // (b) under the limit the two numbers agree, which is what makes (a) meaningful.
    const three = buildSearchIndex({
      posts: [
        post('a', { title: 'Astro one' }),
        post('b', { title: 'Astro two' }),
        post('c', { title: 'Astro three' }),
      ],
      projects: [],
    });

    expect(searchIndex(three, 'astro')).toMatchObject({ total: 3 });
    expect(searchIndex(three, 'astro').results).toHaveLength(3);

    // (c) an empty query has no matches, and says so with both numbers rather than one.
    expect(searchIndex(twelve, '')).toEqual({ results: [], total: 0 });
    expect(searchIndex(twelve, '   ')).toEqual({ results: [], total: 0 });
  });

  it('validates the limit before it reads the query (F28)', () => {
    // Measured before the change: `searchIndex(index, '', {limit: 0})` threw, because the
    // limit is checked first. A rewrite that returns `{results: [], total: 0}` for an
    // empty query reads naturally with the early return moved up — and that would turn a
    // caller's bug into an empty page. These two lines are what stop it.
    const index = buildSearchIndex({ posts: [post('a', { title: 'Astro' })], projects: [] });

    for (const limit of [0, -1]) {
      expect(
        () => searchIndex(index, '', { limit }),
        `an empty query must not make an invalid limit (${limit}) look like a valid call`,
      ).toThrow(`limit must be a positive integer, received ${String(limit)}`);
    }

    // A valid limit on an empty query is not an error: nothing is wrong with the call.
    expect(searchIndex(index, '', { limit: 5 })).toEqual({ results: [], total: 0 });
  });

  it('orders ties by title, so the same query always lists the same results', () => {
    const tied: SearchIndex = buildSearchIndex({
      posts: [post('z', { title: 'Same title' }), post('a', { title: 'Same title' })],
      projects: [],
    });
    const first = titles(searchIndex(tied, 'same'));
    const second = titles(searchIndex(tied, 'same'));

    expect(first).toEqual(second);
    expect(searchIndex(tied, 'same').results.map((result) => result.href)).toEqual([
      '/blog/a',
      '/blog/z',
    ]);
  });
});
