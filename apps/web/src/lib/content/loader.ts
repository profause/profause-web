import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { glob } from 'astro/loaders';
import type { Loader } from 'astro/loaders';
import { findDateProblems, type DateProblemFinding } from './frontmatter';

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

export function auditedMarkdownLoader({ pattern, base }: { pattern: string[]; base: string }): Loader {
  const inner = glob({ pattern, base });

  return {
    ...inner,
    name: `${inner.name}+frontmatter-audit`,
    async load(context) {
      const root = fileURLToPath(new URL(base, context.config.root));

      const problems = readdirSync(root, { recursive: true, encoding: 'utf8' })
        .filter((file) => /\.mdx?$/.test(file))
        .flatMap((file) =>
          findDateProblems(readFileSync(join(root, file), 'utf8')).map(
            (finding) => `${base}/${file}:${finding.line} ${finding.field}: ${describe(finding)}`,
          ),
        );

      if (problems.length > 0) {
        throw new Error(
          `Frontmatter date audit failed. Unquoted values reach the schema as a Date the YAML parser has already reinterpreted, so these are checked as written:\n  ${problems.join('\n  ')}`,
        );
      }

      await inner.load(context);
    },
  };
}
