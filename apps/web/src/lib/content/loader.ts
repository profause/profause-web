import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { glob } from 'astro/loaders';
import type { Loader } from 'astro/loaders';
import { findDateProblems, DateAuditError, type DateProblemFinding } from './frontmatter';

/**
 * The `glob` loader plus a frontmatter date audit over the raw files.
 *
 * Why this is not only a test: YAML converts an **unquoted** `publishedAt: 2026-02-30`
 * into a `Date` before the collection schema runs, and V8 rolls it forward to
 * 2 March, so the schema is handed a perfectly ordinary `2026-03-02` and cannot
 * tell it from an authored one. `docs/ARCHITECTURE.md` §5 requires a date that
 * does not exist to be "an author error in every form the schema accepts, never
 * a date that silently moves to another day", and only the bytes on disk carry
 * that information — so the check has to run before the parser, which is here.
 *
 * `frontmatter.test.ts` runs the same audit over `src/content/**` inside
 * `npm test`, deliberately: if a future change swaps this loader for a plain
 * `glob`, the build stops enforcing the rule but the gate still catches the file.
 */
/** One line per finding, phrased as the fix the author has to make. */
function describe(finding: DateProblemFinding): string {
  return finding.problem === 'impossible-day'
    ? `${finding.value} is not a real calendar day`
    : `${finding.value} has no timezone — add Z or an offset (2026-11-18T10:30:00Z), or drop the time`;
}

/**
 * The audit's problems for one file, each prefixed with the path the author edits.
 *
 * The path is added here rather than by `findDateProblems` because that function is
 * handed a string and does not know where it came from. That is also why the merge-key
 * refusal had to be caught here: thrown from inside the audit it escaped this loop, the
 * build log showed the audit's own `frontmatter.ts` line, and the author was told what
 * was wrong without being told which entry (F18).
 */
function auditFile(root: string, base: string, file: string): string[] {
  const source = readFileSync(join(root, file), 'utf8');

  try {
    return findDateProblems(source).map(
      (finding) => `${base}/${file}:${finding.line} ${finding.field}: ${describe(finding)}`,
    );
  } catch (error) {
    // Only the audit's own refusal is a reportable problem. Anything else is a bug in
    // this module and must keep its stack the way a throw normally would.
    if (!(error instanceof DateAuditError)) throw error;

    return [`${base}/${file}:${error.line} ${error.message}`];
  }
}

/**
 * The entry id the glob loader will give a file: its path inside the collection
 * directory without the extension (`docs/CONTENT.md` — the id is the URL slug). Astro
 * separates id segments with `/` whatever the platform, so the filesystem's separator is
 * normalised; `readdirSync` is the only place the platform one appears.
 */
function entryId(file: string): string {
  return file
    .split('\\')
    .join('/')
    .replace(/\.mdx?$/, '');
}

/**
 * The entries whose stored id is not their file name, phrased for the author.
 *
 * This is where §5's rule for the tolerated `slug` key is enforced: absent, empty or
 * exactly the entry id, nothing else. It runs **after** `glob` has loaded the collection,
 * over `context.store`, because the id is the evidence the rule is about and no reading
 * of the source can stand in for it. `glob` derives an entry's id from a **truthy**
 * frontmatter `slug` before it falls back to the path
 * (`node_modules/astro/dist/content/loaders/glob.js:20`), so a file whose stored id is not
 * its own path is a file whose `slug` replaced it — whatever spelling reached the parser.
 * A quoted scalar, a folded scalar, an alias and a flow mapping have all resolved by then,
 * and the empty string the editor writes is falsy there, so none of those shapes needs a
 * rule of its own. An earlier version of this check walked the YAML tree during the text
 * pass instead; it agreed with the loader on every spelling it was written for, which is
 * the category of check this project has paid for five times — an alias alone went through
 * it, and an alias replaces an id just as well as a quoted string.
 *
 * `storedIds` come from the store, so an expected id that is missing is an id that moved,
 * and an id with no file of that name is where it moved to.
 */
export function slugMismatchProblems(
  base: string,
  files: readonly string[],
  storedIds: readonly string[],
): string[] {
  const expected = files.map((file) => ({ file, id: entryId(file) }));
  const stored = new Set(storedIds);
  const missing = expected.filter((entry) => !stored.has(entry.id));
  if (missing.length === 0) return [];

  const expectedIds = new Set(expected.map((entry) => entry.id));
  const unexplained = storedIds.filter((id) => !expectedIds.has(id));
  const movedTo =
    unexplained.length > 0
      ? ` (stored instead as ${unexplained.map((id) => `"${id}"`).join(', ')})`
      : '';

  return missing.map(
    (entry) =>
      `${base}/${entry.file}: the entry is not stored under its file name "${entry.id}"${movedTo} — a frontmatter \`slug\` replaces it, and the file name is the only slug this site has, so delete the key or write exactly "${entry.id}"`,
  );
}

export function auditedMarkdownLoader({
  pattern,
  base,
}: {
  pattern: string[];
  base: string;
}): Loader {
  const inner = glob({ pattern, base });

  return {
    ...inner,
    name: `${inner.name}+frontmatter-audit`,
    async load(context) {
      const root = fileURLToPath(new URL(base, context.config.root));

      // A missing directory used to surface as a bare `ENOENT: no such file or
      // directory, scandir '…'` from deep inside the loader, which reads like a
      // broken build tool rather than a content problem. The throw stays — an audit
      // that cannot read its input must not report "no problems" — but it says which
      // directory is missing and what the alternative would have cost: collection
      // loaded empty, every page still generated, and a site that publishes nothing
      // while the whole gate stays green.
      let files: string[];
      try {
        files = readdirSync(root, { recursive: true, encoding: 'utf8' });
      } catch (error) {
        throw new Error(
          `Cannot audit frontmatter dates: the content directory "${root}" (loader base "${base}") is missing or unreadable. This is fatal rather than skipped: an empty collection would build a site with no entries and still pass every check.`,
          { cause: error },
        );
      }

      const entries = files.filter((file) => /\.mdx?$/.test(file));

      const problems = entries.flatMap((file) => auditFile(root, base, file));

      if (problems.length > 0) {
        throw new Error(
          `Frontmatter date audit failed. Unquoted values reach the schema as a Date the YAML parser has already reinterpreted, so these are checked as written:\n  ${problems.join('\n  ')}`,
        );
      }

      await inner.load(context);

      // The tolerated `slug` key (§5), checked after the load for the reason given above
      // `slugMismatchProblems`: every entry's id is now the value `glob` derived, so the
      // comparison needs no model of how the frontmatter was written.
      const slugProblems = slugMismatchProblems(base, entries, [...context.store.keys()]);

      if (slugProblems.length > 0) {
        throw new Error(
          `Frontmatter slug check failed. An entry's id is its file name without the extension, and that is the only slug this site has:\n  ${slugProblems.join('\n  ')}`,
        );
      }
    },
  };
}
