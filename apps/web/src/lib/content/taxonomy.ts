import { createHash } from 'node:crypto';
import { compareText } from './order';
import { compareByPublishedAtDesc } from './posts';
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
 *   safe. Two spellings that fold to the same ASCII slug and the same digest (`C#` and
 *   `C++` both become `c`) are merged into one page rather than producing two routes
 *   with one path, and the most used spelling becomes the page's label.
 *
 * Slugs stay ASCII: a `\p{L}` slug would give percent-encoded URLs on a site whose
 * content is English. A term with no ASCII alphanumerics left (`日本語`, `Русский`,
 * `++`) therefore gets `term-` plus a six-hex digest of its folded form, so unrelated
 * non-Latin tags are three reachable pages instead of one page called `term`.
 *
 * Tag and category listings are **unpaginated** on purpose: a tag page shows every
 * entry carrying it. If one ever exceeds the blog's page size, the paginated route is
 * `/blog/tags/[tag]/page/[page]` with the same `paginate`/`paginationHref` pair the
 * index uses — stated here so the gap is a decision rather than an oversight.
 */

export interface TaxonomyTerm {
  /** The label to display: the most used authored spelling for this slug. */
  term: string;
  /** The URL segment: lowercase, `[a-z0-9-]`, never empty. */
  slug: string;
  /** The term's page, built here so no page composes `/blog/tags/…` itself. */
  href: string;
  /** How many published entries use this term (a slug counts an entry once). */
  count: number;
  /** Every spelling that maps to this slug, most used first. */
  variants: string[];
}

/** Which listing a term belongs to. */
export type TaxonomyKind = 'tags' | 'categories';

/**
 * A term's page URL, the only place it is composed: `getStaticPaths` and every link
 * use this, so the generated routes and the links to them cannot drift.
 */
export function taxonomyHref(kind: TaxonomyKind, slug: string): string {
  return `/blog/${kind}/${slug}`;
}

/** The text a slug is built from: compatibility-decomposed, marks dropped, lowercased. */
function foldTerm(term: string): string {
  return term
    .normalize('NFKD')
    // Drop the combining marks NFKD split off, so `déjà` becomes `deja`.
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/** A URL-safe segment for a term: lowercase, alphanumerics joined by single dashes. */
export function termSlug(term: string): string {
  const folded = foldTerm(term);
  const slug = folded.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (slug.length > 0) return slug;

  // Nothing survived the ASCII fold: `日本語`, `Русский`, `++`, `???`. One shared
  // `term` fallback put unrelated tags on one page, so the folded text's digest keeps
  // them distinct while the URL stays ASCII. Already-slugged input (`term-a1b2c3`)
  // passes through unchanged, because it has alphanumerics and takes the branch above.
  //
  // The text is trimmed and its inner whitespace collapsed first, because the ASCII
  // branch merges `AI & ML` and `AI  &  ML` through `[^a-z0-9]+` while a digest of the
  // raw text would not: a stray space in a YAML tag is invisible on the page, and two
  // pages labelled `日本語` splitting the entries between them is the one thing the
  // digest exists to prevent (F19).
  //
  // This namespace is not reserved: an authored tag spelled `term-77710a` takes the
  // ASCII branch above and lands on the same slug as `日本語`. That merges two pages
  // rather than requiring authors to know a prefix rule.
  const digest = createHash('sha256')
    .update(folded.trim().replace(/\s+/g, ' '))
    .digest('hex')
    .slice(0, 6);

  return `term-${digest}`;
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

      const kind: TaxonomyKind = field === 'tags' ? 'tags' : 'categories';

      return {
        term: variants[0] ?? slug,
        slug,
        href: taxonomyHref(kind, slug),
        count: bucket.ids.size,
        variants,
      };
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

/**
 * Published entries carrying a term, newest first. Unknown slug yields an empty list.
 *
 * Generic in the entry type, as `relatedPosts` is: a tag page hands in
 * `CollectionEntry<'blog'>[]`, and it must get the same type back or `render()` on the
 * result does not compile without a cast (T1).
 */
export function postsWithTag<T extends BlogEntryLike>(entries: readonly T[], slug: string): T[] {
  const wanted = termSlug(slug);

  return entries
    .filter((entry) => !entry.data.draft && entry.data.tags.some((tag) => termSlug(tag) === wanted))
    // Same tiebreak as every other listing: two posts on one day are the normal case
    // here, because most entries carry a date-only `publishedAt` (T2).
    .sort(compareByPublishedAtDesc);
}

/** Published entries in a category, newest first. Unknown slug yields an empty list. */
export function postsInCategory<T extends BlogEntryLike>(entries: readonly T[], slug: string): T[] {
  const wanted = termSlug(slug);

  return entries
    .filter((entry) => !entry.data.draft && termSlug(entry.data.category) === wanted)
    .sort(compareByPublishedAtDesc);
}
