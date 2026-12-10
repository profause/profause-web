import { compareText } from './order';
import type { BlogEntryLike } from './types';

/**
 * Taxonomy terms derived from the entries themselves.
 *
 * `category` is a free string in the schema (docs/ARCHITECTURE.md §5) and deliberately
 * not the news classifier's union, so tag and category pages cannot be a fixed list
 * compiled into a page: they are whatever the published entries use. Two consequences
 * that shape this module:
 *
 * - A new category needs no code change, and a typo'd one appears as its own page
 *   (visible in the listing) rather than silently collapsing into an "other" bucket.
 * - Terms keep their authored spelling — `C#`, `AI & ML`, `déjà vu` — and only the URL
 *   segment is slugified, so the page title can show the term and the link can be
 *   safe. Two spellings that slugify identically (`C#` and `C++` both become `c`) are
 *   merged into one page rather than producing two routes with one path, and the most
 *   used spelling becomes the page's label.
 */

export interface TaxonomyTerm {
  /** The label to display: the most used authored spelling for this slug. */
  term: string;
  /** The URL segment: lowercase, `[a-z0-9-]`, never empty. */
  slug: string;
  /** How many published entries use this term (a slug counts an entry once). */
  count: number;
  /** Every spelling that maps to this slug, most used first. */
  variants: string[];
}

/** A URL-safe segment for a term: lowercase, alphanumerics joined by single dashes. */
export function termSlug(term: string): string {
  const slug = term
    .normalize('NFKD')
    // Drop the combining marks NFKD split off, so `déjà` becomes `deja`.
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  // A term made entirely of punctuation — `++`, `?` — has no alphanumerics left.
  // Folding them all to one fallback keeps such terms reachable instead of
  // producing an empty URL segment.
  return slug.length > 0 ? slug : 'term';
}

function termsOf(field: 'tags' | 'category') {
  return (entry: BlogEntryLike): string[] =>
    field === 'tags' ? entry.data.tags : [entry.data.category];
}

function collect(entries: readonly BlogEntryLike[], field: 'tags' | 'category'): TaxonomyTerm[] {
  const bySlug = new Map<string, { spellings: Map<string, number>; ids: Set<string> }>();

  for (const entry of entries) {
    if (entry.data.draft) continue;

    for (const term of termsOf(field)(entry)) {
      const slug = termSlug(term);
      const bucket = bySlug.get(slug) ?? { spellings: new Map<string, number>(), ids: new Set<string>() };

      bucket.spellings.set(term, (bucket.spellings.get(term) ?? 0) + 1);
      bucket.ids.add(entry.id);
      bySlug.set(slug, bucket);
    }
  }

  return [...bySlug.entries()]
    .map(([slug, bucket]) => {
      const variants = [...bucket.spellings.entries()]
        .sort((a, b) => (b[1] === a[1] ? compareText(a[0], b[0]) : b[1] - a[1]))
        .map(([spelling]) => spelling);

      return { term: variants[0] ?? slug, slug, count: bucket.ids.size, variants };
    })
    // Order readers by slug, not by label: a slug is already lowercase, so the list
    // reads alphabetically instead of capitals-first, and it stays locale-independent.
    .sort((a, b) => compareText(a.slug, b.slug));
}

/** Every tag used by published entries, alphabetical, with usage counts. */
export function blogTags(entries: readonly BlogEntryLike[]): TaxonomyTerm[] {
  return collect(entries, 'tags');
}

/** Every category used by published entries, alphabetical, with usage counts. */
export function blogCategories(entries: readonly BlogEntryLike[]): TaxonomyTerm[] {
  return collect(entries, 'category');
}

/** Published entries carrying a term, newest first. Unknown slug yields an empty list. */
export function postsWithTag(entries: readonly BlogEntryLike[], slug: string): BlogEntryLike[] {
  const wanted = termSlug(slug);

  return entries
    .filter((entry) => !entry.data.draft && entry.data.tags.some((tag) => termSlug(tag) === wanted))
    .sort((a, b) => b.data.publishedAt.valueOf() - a.data.publishedAt.valueOf());
}

/** Published entries in a category, newest first. Unknown slug yields an empty list. */
export function postsInCategory(entries: readonly BlogEntryLike[], slug: string): BlogEntryLike[] {
  const wanted = termSlug(slug);

  return entries
    .filter((entry) => !entry.data.draft && termSlug(entry.data.category) === wanted)
    .sort((a, b) => b.data.publishedAt.valueOf() - a.data.publishedAt.valueOf());
}
