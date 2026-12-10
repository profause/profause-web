import { fold } from './fold';
import { splitFencedCode } from './reading-time';
import type { BlogEntryLike, ProjectEntryLike } from './types';

/**
 * The build-time search index and the query that reads it.
 *
 * Both halves are pure and dependency-free, so the index is generated at build time by
 * a page (or an endpoint) and the same ranking runs in the browser with no server: the
 * site stays `output: 'static'` (`docs/ARCHITECTURE.md` §5 ADR-001), and search costs
 * one JSON fetch rather than a function invocation.
 *
 * What is indexed is decided here rather than in the component, for the same reason
 * `publishedPosts` decides what appears on the site: one place to read, one place to
 * test. Titles, summaries, taxonomy terms and body prose — body **code is stripped**,
 * because a fenced listing's identifiers are noise in a search result and they dominate
 * the payload.
 *
 * **Matching is by substring, not by word**, and that is deliberate: the fold leaves CJK
 * as one long run with no word boundaries, so a boundary-anchored rule would make `本語`
 * unfindable inside `日本語` — the case the term-slug digest exists for on the taxonomy
 * side. The cost is that a short query matches inside longer words (`art` finds a body
 * about cartography) and a single character can match most of the site; that is why the
 * empty-query case returns nothing and why a caller passes a `limit` and announces the
 * total rather than rendering everything. Pinned by `search.test.ts`, so a later move to
 * prefix matching is a decision that has to change a test rather than a side effect.
 *
 * Two behaviours are deliberate and pinned by tests:
 *
 * - An empty or whitespace-only query returns **no results**, not every entry. A
 *   combobox that lists the whole site the moment it is focused has answered a question
 *   nobody asked.
 * - Drafts are excluded here. The index is generated from `getCollection`, which
 *   returns drafts, so filtering at this boundary is what keeps an unpublished title
 *   out of a payload the browser receives — `publishedPosts` filters pages, and a
 *   search index is a page as far as a draft is concerned.
 */

/** One indexed page. `href` is the route a result links to. */
export interface SearchDocument {
  /** Route path, e.g. `/blog/reading-time-is-a-documented-guess`. */
  href: string;
  kind: 'article' | 'project';
  title: string;
  /** The article's description or the project's summary, shown under the title. */
  summary: string;
  /** Tags and category, or the project's stack — matched, and shown as context. */
  terms: string[];
  /** Body prose with fenced code removed. Never rendered as HTML. */
  body: string;
}

export interface SearchIndex {
  /** Bumped when the document shape changes, so a cached payload is recognisably old. */
  version: 1;
  documents: SearchDocument[];
}

/** A result: the document plus why it matched, so a caller can show the reason. */
export interface SearchResult extends SearchDocument {
  score: number;
}

/**
 * The route a document lives at. This is the one place in this module that knows the
 * URL shape, and it is a duplicate of what the pages derive from `getStaticPaths`
 * (`/blog/<id>` and `/projects/<id>`); `src/lib/blog-urls.ts` owns the taxonomy and
 * pagination shapes on the presentation side, and when it grows entry URLs this should
 * delegate rather than keep a second copy.
 */
function hrefFor(kind: SearchDocument['kind'], id: string): string {
  return kind === 'article' ? `/blog/${id}` : `/projects/${id}`;
}

/**
 * How much of a body is stored per document.
 *
 * Measured on the five entries this site ships: 15 kB of JSON for 5 documents, about
 * 3 kB each, nearly all of it body text — so the payload grows linearly and 50 articles
 * would be a 150 kB fetch before compression. The cap keeps a reader's first result
 * quick, and the cost is stated rather than hidden: a term that appears only in the
 * last part of a very long article is not found by search. 4000 characters is longer
 * than most of these articles' prose, so in practice the limit binds on future writing.
 * The cap measures **prose only once the fence rule holds**: before the splitter learned
 * to read CRLF, a Windows-written entry was capped on its code, which collapsed the
 * stored body to the length of its listing (F22).
 */
export const MAX_INDEXED_BODY = 4000;

/** Body prose for the index: fenced code removed, whitespace collapsed, capped. */
function indexableProse(body: string | undefined): string {
  if (body === undefined) return '';

  const prose = splitFencedCode(body).prose.replace(/\s+/g, ' ').trim();

  if (prose.length <= MAX_INDEXED_BODY) return prose;

  // Cut at a word boundary, so the last stored token is a word rather than half of one
  // that would then match nothing — but only when there is one to cut at. A body with no
  // space in its first `MAX_INDEXED_BODY` characters (CJK prose, or one long token) has
  // `lastIndexOf` return -1, and `slice(0, -1)` would store everything but the last
  // character: the cap would not cap, which is the one case it exists for (F25).
  const cut = prose.lastIndexOf(' ', MAX_INDEXED_BODY);

  return prose.slice(0, cut > 0 ? cut : MAX_INDEXED_BODY);
}

/** Published articles, indexed. */
function articleDocuments(entries: readonly BlogEntryLike[]): SearchDocument[] {
  return entries
    .filter((entry) => !entry.data.draft)
    .map((entry) => ({
      href: hrefFor('article', entry.id),
      kind: 'article' as const,
      title: entry.data.title,
      summary: entry.data.description,
      terms: [...entry.data.tags, entry.data.category],
      body: indexableProse(entry.body),
    }));
}

/** Published projects, indexed. */
function projectDocuments(entries: readonly ProjectEntryLike[]): SearchDocument[] {
  return entries
    .filter((entry) => !entry.data.draft)
    .map((entry) => ({
      href: hrefFor('project', entry.id),
      kind: 'project' as const,
      title: entry.data.title,
      summary: entry.data.summary,
      terms: [...entry.data.stack],
      body: indexableProse(entry.body),
    }));
}

export interface SearchSources {
  posts: readonly BlogEntryLike[];
  projects: readonly ProjectEntryLike[];
}

/**
 * The index, ordered the way results are listed when scores tie: articles and projects
 * interleaved by title, so two builds produce the same byte-identical JSON and a
 * client-side cache can tell "changed" from "reordered".
 */
export function buildSearchIndex({ posts, projects }: SearchSources): SearchIndex {
  const documents = [...articleDocuments(posts), ...projectDocuments(projects)].sort((a, b) =>
    a.title < b.title ? -1 : a.title > b.title ? 1 : 0,
  );

  return { version: 1, documents };
}

/**
 * The query's tokens, folded and deduplicated.
 *
 * Deduplicated because the score adds a weight per token: measured before this, one
 * document scored 13 for `astro`, 26 for `astro astro` and 39 for `astro ASTRO astro`,
 * so repeating a word in the query amplified a document's own score and could reorder
 * results. A reader who types the same word twice has not asked a different question
 * (F27).
 *
 * Exported so the search UI tokens a query with this rule rather than a copy of it: a
 * second split would drift without any test noticing, because each side's rows pin its
 * own copy and neither pins the other (`c++` was the drift that stayed green, F45).
 */
export function tokens(query: string): string[] {
  return [
    ...new Set(
      fold(query)
        .split(/[^\p{L}\p{N}+#]+/u)
        .filter((token) => token.length > 0),
    ),
  ];
}

/**
 * Where a token matched, heaviest first. A title hit is what the reader meant; a body
 * hit is a mention. The weights are numbers rather than a list so a multi-token query
 * adds up: three body hits do not outrank one title hit (`3 × 1 < 10`).
 */
const WEIGHT = {
  title: 10,
  terms: 4,
  summary: 2,
  body: 1,
} as const;

function scoreDocument(document: SearchDocument, tokens: readonly string[]): number {
  const title = fold(document.title);
  const summary = fold(document.summary);
  const terms = fold(document.terms.join(' '));
  const body = fold(document.body);

  let score = 0;

  for (const token of tokens) {
    // `includes`, not a word-boundary match — see the module docstring: CJK has no
    // boundaries to anchor to. Every token must appear somewhere: a query is a
    // conjunction, not a wish list, so "astro firestore" does not return every Astro
    // article when nothing mentions both.
    if (
      !title.includes(token) &&
      !terms.includes(token) &&
      !summary.includes(token) &&
      !body.includes(token)
    ) {
      return 0;
    }

    if (title.includes(token)) score += WEIGHT.title;
    if (terms.includes(token)) score += WEIGHT.terms;
    if (summary.includes(token)) score += WEIGHT.summary;
    if (body.includes(token)) score += WEIGHT.body;
  }

  return score;
}

export interface SearchOptions {
  /** Maximum results. Default 10. Must be a positive integer. */
  limit?: number;
}

/**
 * What a query returns: the ranked page a component renders, and how many documents
 * matched before the limit was applied.
 *
 * `total` is returned rather than left derivable, because a combobox has to announce the
 * size of the answer honestly ("12 matches, showing 10") and the only way to learn it
 * otherwise is to ask for every result and slice — a duty every caller has to remember.
 * Both numbers are pinned by tests where the limit binds, which is the only case in
 * which they differ.
 */
export interface SearchResponse {
  /** Ranked matches, truncated to `limit`. */
  results: SearchResult[];
  /** How many documents matched, before `limit`. */
  total: number;
}

/**
 * Ranked results for a query. Empty for an empty query — see the module docstring —
 * and empty when nothing matches, which is the caller's cue to show "no results"
 * rather than an empty list with no explanation.
 *
 * The limit is validated **before** the query is read, so an invalid `limit` throws even
 * when the query is empty: a misconfigured caller is a bug whether or not the reader has
 * typed anything yet, and an early return above the check would turn that throw into a
 * plausible-looking `{ results: [], total: 0 }`.
 */
export function searchIndex(
  index: SearchIndex,
  query: string,
  options: SearchOptions = {},
): SearchResponse {
  const { limit = 10 } = options;
  // Rejected rather than quietly emptied, as `itemsForPage` and `relatedPosts` do: a
  // non-positive or fractional limit is a caller error, and returning an empty response
  // would render as "no results" instead of as the bug it is.
  if (!Number.isInteger(limit) || limit < 1) {
    throw new Error(`limit must be a positive integer, received ${String(limit)}`);
  }

  const terms = tokens(query);
  if (terms.length === 0) return { results: [], total: 0 };

  const scored: SearchResult[] = [];
  for (const document of index.documents) {
    const score = scoreDocument(document, terms);
    if (score > 0) scored.push({ ...document, score });
  }

  // Score, then title, then href: a total order, so the same query on the same index
  // always lists the same results in the same order — in a browser and in a test alike.
  scored.sort((a, b) => {
    if (a.score !== b.score) return b.score - a.score;
    if (a.title !== b.title) return a.title < b.title ? -1 : 1;

    return a.href < b.href ? -1 : 1;
  });

  // `total` before the slice: the count the reader is told is the size of the answer,
  // not the size of the page they happen to be shown.
  return { results: scored.slice(0, limit), total: scored.length };
}
