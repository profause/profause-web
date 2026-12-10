// Both imports are Astro's own copies of its frontmatter parser and are undeclared on
// purpose: the dependency that matters is the one the build loads, and declaring either
// would invite npm to install a second copy at a version of our choosing — exactly what
// the same-tree assertion in `schemas.test.ts` exists to catch.
import { extractFrontmatter } from '@astrojs/internal-helpers/frontmatter';
import { isMap, isScalar, parseDocument, Scalar } from 'yaml';
import { isIsoShapedDate, isRealCalendarDay, isZoneLessDateTime } from './schemas';

/**
 * Source audit for frontmatter date values that YAML has already reinterpreted.
 *
 * `schemas.ts` validates what reaches it, and by then an **unquoted** impossible date
 * is unrecoverable: YAML converts `publishedAt: 2026-02-30` into a `Date` before the
 * collection schema runs, V8 rolls it forward to 2 March, and the schema sees a
 * perfectly ordinary `2026-03-02`. Quoting the value keeps it a string and the schema
 * rejects it, so the same mistake is a build failure written one way and a silent
 * day-shift written the other:
 *
 * ```
 * publishedAt: 2026-02-30    # reaches the schema as 2026-03-02, build passes
 * publishedAt: '2026-02-30'  # reaches the schema as text, build fails
 * ```
 *
 * **There is no line model here, and there must not be one.** This module used to read
 * the frontmatter as text — a fence regex, a key regex, an indentation gate, a block
 * scalar tracker and a BOM strip — and each round of review found another way of
 * writing the same mapping that the model did not see: a flow mapping, a value on the
 * next line, a tag, an anchor, a closing fence with a trailing space. Every one of them
 * built green with the day moved. So the question "what is a field and what is its
 * value" is answered by the parser, not by counting characters:
 *
 * - `extractFrontmatter` is Astro's own splitter, so the three cases the regexes were
 *   written for — a closing fence at EOF, trailing whitespace after it, a BOM — are
 *   handled by the code that handles them during the build.
 * - `parseDocument` runs with the same options Astro uses (`timestamp` tag, `merge`,
 *   core schema), so the tree is the one the collection loader sees.
 * - A root-mapping scalar whose value is a `Date` is a date value that YAML has already
 *   reinterpreted. Its `range` slices to the text the author wrote — anchor and tag
 *   syntax sit outside the range — and `YAML_TIMESTAMP` in `schemas.ts` decides whether
 *   that text is a timestamp at all.
 *
 * The only text this module inspects is that value text; a nested mapping is not the
 * root mapping, so `seo: { publishedAt: … }` stays the strict schema's business and the
 * audit does not invent a line for it.
 *
 * Two shapes the tree exposes that this walk deliberately handles rather than ignores:
 *
 * - An **alias** (`updatedAt: *d`) is not a scalar and is skipped: the anchored field it
 *   points at is a root item of its own and is audited there. Its written text is `*d`,
 *   which is not a timestamp, so auditing it could only ever produce a wrong line.
 * - A **merge key** (`<<: { publishedAt: … }`) resolves to fields that never appear as
 *   root items, so a walk cannot see the date inside it — and `merge: true` means the
 *   collection schema sees the merged field, not the `<<`. That is the one shape where
 *   this audit would answer "nothing wrong" about a value it never looked at, so it
 *   fails closed and asks for the fields to be written plainly. No entry needs a merge
 *   key; a false failure is the cheap direction.
 */

/** The date fields declared by the blog and project schemas (docs/ARCHITECTURE.md §5). */
export const DATE_FIELDS = ['publishedAt', 'updatedAt', 'startDate', 'endDate'] as const;

export type DateField = (typeof DATE_FIELDS)[number];

export type DateProblem = 'impossible-day' | 'missing-zone';

export interface DateProblemFinding {
  /** The mapping key, as written. */
  field: string;
  /** The value as authored, without surrounding quotes, a tag or an anchor. */
  value: string;
  /** 1-based line number inside the file. */
  line: number;
  problem: DateProblem;
}

function isDateField(key: string): key is DateField {
  return (DATE_FIELDS as readonly string[]).includes(key);
}

/**
 * A frontmatter shape the audit refuses outright rather than reports — today only a root
 * merge key, which is invisible to a walk of root items (see the module docstring).
 *
 * It carries the line so a caller can report it like any other finding. This is a class
 * rather than a bare `Error` because `loader.ts` has to tell it apart from a finding on
 * one hand and from a programming mistake on the other: it prefixes this error with the
 * entry's path and rethrows anything else (F18 — the throw used to escape the loader's
 * per-file loop, so the build log named the audit's own source line instead of the
 * author's entry).
 */
export class DateAuditError extends Error {
  /** 1-based line number inside the file. */
  readonly line: number;

  constructor(message: string, line: number) {
    super(message);
    this.name = 'DateAuditError';
    this.line = line;
  }
}

/** 1-based line of a character offset in the file, counting from its start. */
function lineOf(source: string, index: number): number {
  let line = 1;
  for (let position = 0; position < index; position += 1) {
    if (source[position] === '\n') line += 1;
  }

  return line;
}

/**
 * Every root-mapping date value whose written form would be accepted by the schema but
 * mean something other than what was written: a day that does not exist, or a timestamp
 * with no zone (D4). Empty for a well-formed entry.
 */
export function findDateProblems(source: string): DateProblemFinding[] {
  const text = extractFrontmatter(source);
  if (text === undefined) return [];

  const document = parseDocument(text, { customTags: ['timestamp'], merge: true, schema: 'core' });

  // Frontmatter that does not parse is a different error, and Astro's own message names
  // the line and column better than this audit could: stay out of the way rather than
  // reporting a date problem inside a document it only half understood.
  if (document.errors.length > 0 || !isMap(document.contents)) return [];

  // A merge key (`<<`) resolves into fields that are never root items, so the date
  // inside one is invisible to this walk while `merge: true` hands it to the schema.
  // Fail closed: the alternative is a green build publishing the day YAML rolled to.
  //
  // Where the frontmatter starts in the file, so ranges inside it map to real lines.
  // Needed by the merge check below as well, which is why it is not folded into the walk.
  const frontmatterStart = Math.max(0, source.indexOf(text));

  const mergeKey = document.contents.items.find(
    (item) => item.key instanceof Scalar && typeof item.key.value === 'symbol',
  );
  if (mergeKey !== undefined) {
    throw new DateAuditError(
      'Frontmatter uses a YAML merge key (`<<`): write the fields plainly. A date inside a merged map never appears as a root field, so the audit cannot check it and an impossible date there would publish as the day YAML rolls it to.',
      lineOf(source, frontmatterStart + (mergeKey.key.range?.[0] ?? 0)),
    );
  }

  const findings: DateProblemFinding[] = [];

  for (const item of document.contents.items) {
    const field = isScalar(item.key) ? String(item.key.value) : undefined;
    const node = item.value;
    if (field === undefined || !isScalar(node)) continue;

    // A `Date` value is the case this audit exists for: the written day and zone are
    // gone from the value, but not from the source text the node's range points at. A
    // string value is already text, so a quoted impossible date is reported here too —
    // the schema fails that build anyway, and naming it the same way keeps the report
    // independent of which spelling the author used.
    const written =
      node.value instanceof Date
        ? text.slice(node.range?.[0] ?? 0, node.range?.[1] ?? 0)
        : typeof node.value === 'string' && isDateField(field)
          ? node.value
          : undefined;

    if (written === undefined || !isIsoShapedDate(written)) continue;

    const problem: DateProblem | undefined = !isRealCalendarDay(written)
      ? 'impossible-day'
      : isZoneLessDateTime(written)
        ? 'missing-zone'
        : undefined;

    if (problem !== undefined) {
      const line = lineOf(source, frontmatterStart + (node.range?.[0] ?? 0));

      findings.push({ field, value: written, line, problem });
    }
  }

  return findings;
}
