import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { buildSearchIndex } from '../lib/content/search';

/**
 * The search index, as a static JSON file (P3-06).
 *
 * `output: 'static'` means this is an **endpoint**, not a function: the build writes
 * `dist/search-index.json` once and the combobox fetches it, so search costs a file and
 * no invocation (ADR-001).
 *
 * Nothing about *what* is indexed lives here. `buildSearchIndex` owns the document
 * shape, the prose-only body and the draft filter — this file only hands it the two
 * collections, because `getCollection` is the one thing that needs the Astro runtime.
 *
 * Two consequences worth knowing, both asserted in `scripts/verify/build.mjs`:
 *
 * - The endpoint is invisible to the page walk (which looks for `index.html`) and to
 *   `@astrojs/sitemap` (which skips non-page routes), so if it ever stopped emitting,
 *   every other check would stay green and the combobox would search nothing. The gate
 *   therefore parses this file itself and compares it against the entries on disk.
 * - `getCollection` returns drafts, so the draft filter is `buildSearchIndex`'s, and
 *   the gate's assertion is derived from the frontmatter rather than from a count.
 */
export const GET: APIRoute = async () => {
  const [posts, projects] = await Promise.all([getCollection('blog'), getCollection('projects')]);
  const index = buildSearchIndex({ posts, projects });

  return new Response(JSON.stringify(index), {
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
};
