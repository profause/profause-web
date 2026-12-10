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

export function auditedMarkdownLoader({ pattern, base }: { pattern: string[]; base: string }): Loader {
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

      const problems = files
        .filter((file) => /\.mdx?$/.test(file))
        .flatMap((file) => auditFile(root, base, file));

      if (problems.length > 0) {
        throw new Error(
          `Frontmatter date audit failed. Unquoted values reach the schema as a Date the YAML parser has already reinterpreted, so these are checked as written:\n  ${problems.join('\n  ')}`,
        );
      }

      await inner.load(context);
    },
  };
}
