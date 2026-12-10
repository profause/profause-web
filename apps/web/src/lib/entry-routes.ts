/**
 * The flat-entries rule, enforced where the routes are built (F24).
 *
 * A content entry's `id` is its path inside the collection, minus the extension, so
 * `src/content/blog/2026/hello-world.mdx` has the id `2026/hello-world`. `[slug].astro`
 * cannot turn that into a route: the parameter would contain a `/`, and Astro's own
 * failure is `TypeError: Missing parameter: slug` — a message that names a route and no
 * file, which is the worst shape a build error can have for an author who has just
 * followed the documentation.
 *
 * Entries stay flat: one path segment, the file name is the slug. A dated-path URL scheme
 * would change the sitemap, the tag pages, `relatedPosts` links and every canonical, so
 * it is a product decision rather than a filing habit — and `docs/CONTENT.md` states the
 * rule. This guard exists so that a file which breaks it fails with its own path and the
 * reason instead of a parser error about a parameter.
 *
 * It runs over **every** entry, drafts included: a nested draft is harmless until someone
 * publishes it, and the author should learn that from the build they are running now
 * rather than from the one where the `draft` flag changes.
 */

/** The shape this needs from an entry — `CollectionEntry` satisfies it as it is. */
interface FlatEntry {
  id: string;
  filePath?: string | undefined;
}

export function assertFlatEntryIds(collection: string, entries: readonly FlatEntry[]): void {
  const nested = entries.filter((entry) => entry.id.includes('/'));
  if (nested.length === 0) {
    return;
  }

  const files = nested.map((entry) => `  ${entry.filePath ?? entry.id}`).join('\n');
  throw new Error(
    [
      `Nested ${collection} entries are not supported: entries are flat, one path segment, so the file name is the slug.`,
      `These entries are nested:`,
      files,
      `Move each file to src/content/${collection}/<slug>.mdx (or .md). A nested id cannot become a [slug] route — the parameter would contain a "/" — and the build would fail with "Missing parameter: slug" instead of naming the file.`,
      `docs/CONTENT.md states the rule.`,
    ].join('\n'),
  );
}
