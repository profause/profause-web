import { describe, expect, it } from 'vitest';
import { fold } from './fold';
import { buildSearchIndex, searchIndex } from './search';
import { termSlug } from './taxonomy';
import type { BlogEntryLike } from './types';

/**
 * The fold is shared (`fold.ts`) and this file is why sharing alone is not enough: a
 * second copy pasted in a year would still satisfy every unit test of `fold`, and this
 * suite would still fail. Both assertions below go through a public API — the tag page's
 * URL (`termSlug`) and what a reader's query finds (`searchIndex`) — so the thing pinned
 * is that the two agree, not that one function equals itself.
 *
 * The pairs are the cases a fold exists for, one per failure mode: a decomposed accent
 * (`é` typed two ways), a case fold (`Straße`/`straße`), a spacing difference
 * (`DEJA VU`/`déjà vu`), an NFKD compatibility character (`ﬁ`), a Turkish dotted capital
 * (`İ`), and a term that survives the fold with nothing ASCII left.
 *
 * Both halves are asserted for every pair inside **one** test, on purpose: it is what
 * makes the narrowed-range control fail here once rather than twice, so the control's
 * blast radius is legible (one row here, one taxonomy row, nothing else).
 */
const PAIRS: { readonly a: string; readonly b: string; readonly what: string }[] = [
  { a: 'é', b: 'e\u0301', what: 'a precomposed accent against the same letter plus U+0301' },
  { a: 'Straße', b: 'straße', what: 'the capital eszett against the lowercase' },
  { a: 'DEJA VU', b: 'déjà vu', what: 'shouted ASCII against the accented spelling' },
  { a: 'ﬁle', b: 'file', what: 'the ﬁ ligature against the two letters NFKD splits it into' },
  {
    a: 'İstanbul',
    b: 'istanbul',
    what: 'Turkish dotted capital I (U+0130 → I + U+0307) against plain ASCII',
  },
  { a: '日本語', b: '日本語 ', what: 'a trailing space in a term that has no ASCII at all' },
];

function post(id: string, data: Partial<BlogEntryLike['data']> = {}, body = ''): BlogEntryLike {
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

describe('the fold both consumers use', () => {
  it("gives each pair one tag URL and lets the twin's spelling find the document", () => {
    for (const { a, b, what } of PAIRS) {
      const slugA = termSlug(a);
      const slugB = termSlug(b);

      expect(
        slugA,
        `${what}: ${JSON.stringify(a)} and ${JSON.stringify(b)} must share a tag page`,
      ).toBe(slugB);

      // One entry per pair, indexed and titled with one spelling; the query is the other.
      // A fold that drifted in the search module alone would still fail this line, which
      // is the half a shared import cannot guarantee by itself.
      const index = buildSearchIndex({
        posts: [post('twin', { title: a, description: `${a} summary` }, a)],
        projects: [],
      });

      expect(
        searchIndex(index, b).results.map((result) => result.href),
        `${what}: a query for ${JSON.stringify(b)} must find the document written ${JSON.stringify(a)} (slug ${slugA} against ${slugB})`,
      ).toEqual(['/blog/twin']);
    }
  });

  it('exposes the shared fold the two consumers were built on', () => {
    // `termSlug` and `searchIndex` both import `./fold`; a divergence between them is now
    // an import change rather than a quiet behaviour change, and this line says so.
    expect(fold('DÉJÀ VU')).toBe('deja vu');
  });
});
