import { isIsoShapedDate, isRealCalendarDay, isZoneLessDateTime } from './schemas';

/**
 * Source-text audit for the frontmatter date fields.
 *
 * `schemas.ts` validates what reaches it, and by then an **unquoted** impossible
 * date is unrecoverable: YAML converts `publishedAt: 2026-02-30` into a `Date`
 * before the schema runs, V8 rolls it forward to 2 March, and the schema sees a
 * perfectly ordinary `2026-03-02`. Quoting the value keeps it a string and the
 * schema rejects it, so the same mistake is a build failure written one way and
 * a silent day-shift written the other:
 *
 * ```
 * publishedAt: 2026-02-30    # reaches the schema as 2026-03-02, build passes
 * publishedAt: '2026-02-30'  # reaches the schema as text, build fails
 * ```
 *
 * Only the authored text can tell the two apart, so this module reads the files
 * themselves and `frontmatter.test.ts` runs it over `src/content/**` inside
 * `npm test`. Everything here is pure string work — no YAML parser, no Astro —
 * because the point is to inspect the bytes before a parser interprets them.
 *
 * Two things in a text-level reader answer "nothing wrong" about lines it never
 * really understood, so both are handled explicitly rather than assumed away:
 * a UTF-8 BOM before the opening `---` (D2) and content of a block scalar that
 * looks like a mapping line (D3).
 */

/** The date fields declared by the blog and project schemas (docs/ARCHITECTURE.md §5). */
export const DATE_FIELDS = ['publishedAt', 'updatedAt', 'startDate', 'endDate'] as const;

export type DateField = (typeof DATE_FIELDS)[number];

export type DateProblem = 'impossible-day' | 'missing-zone';

export interface DateProblemFinding {
  field: DateField;
  /** The value as authored, with surrounding quotes removed. */
  value: string;
  /** 1-based line number inside the file. */
  line: number;
  problem: DateProblem;
}

/**
 * Anchored at the start of the **decoded** text, after a BOM has been stripped in
 * `findImpossibleDates` — not at byte 0. Windows editors write a BOM, and an
 * anchor that never matched one made the whole file invisible to this audit while
 * the YAML parser tolerated it: the impossible date inside built green.
 */
const FRONTMATTER_BLOCK = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/;

/** Any mapping key at the current indentation: used to find block scalar openers. */
const KEY_LINE = /^(\s*)([A-Za-z_][\w.-]*)\s*:\s*(.*?)$/;

/** A YAML block scalar indicator: `|`, `>`, `|-`, `>+`, `|2`, `>-2`. */
const BLOCK_SCALAR = /^[|>][-+]?[0-9]?$/;

function isDateField(key: string): key is DateField {
  return (DATE_FIELDS as readonly string[]).includes(key);
}

/**
 * The value as authored, without a YAML comment or the surrounding quotes. YAML
 * only starts a comment after whitespace, so `2026-02-30 # a note` ends at the
 * hash while a value with no space before it does not.
 */
function authoredValue(value: string): string {
  const quoted = /^\s*(['"])(.*?)\1/.exec(value);
  if (quoted !== null) return quoted[2] ?? '';

  const trimmed = value.trim();
  const comment = /\s#/.exec(trimmed);

  return (comment === null ? trimmed : trimmed.slice(0, comment.index)).trim();
}

/**
 * Every date field in the file's frontmatter whose written value would be accepted
 * by the schema but mean something other than what was written: a day that does not
 * exist, or a timestamp with no zone (D4). Empty for a well-formed entry.
 */
export function findDateProblems(source: string): DateProblemFinding[] {
  const text = source.startsWith('\uFEFF') ? source.slice(1) : source;
  const block = FRONTMATTER_BLOCK.exec(text);
  if (block === null) return [];

  const findings: DateProblemFinding[] = [];
  const lines = (block[1] ?? '').split(/\r?\n/);

  /** Indentation of the line that opened a block scalar we are currently inside. */
  let insideScalarIndent: number | undefined;

  lines.forEach((line, index) => {
    const indent = line.length - line.trimStart().length;

    // Content of `description: |` is not frontmatter mapping, whatever it looks
    // like: an author's note that happens to start `publishedAt:` is text, not a
    // field, and flagging it failed a build with nothing wrong with it (D3). The
    // scalar ends at the first non-blank line indented no deeper than the line
    // that opened it; blank lines inside it stay inside it.
    if (insideScalarIndent !== undefined) {
      if (line.trim() === '' || indent > insideScalarIndent) return;
      insideScalarIndent = undefined;
    }

    const match = KEY_LINE.exec(line);
    if (match === null) return;

    const [, , key = '', rawValue = ''] = match as unknown as [string, string, string];
    const value = authoredValue(rawValue);

    if (BLOCK_SCALAR.test(value)) {
      insideScalarIndent = indent;
      return;
    }

    // A value that is not ISO-shaped is the schema's problem, not this audit's: the
    // schema rejects it in the build with a message naming the field. Two things it
    // cannot catch are caught here, because YAML has already turned the unquoted
    // form into a `Date` whose written day and zone are both gone.
    if (!isDateField(key) || !isIsoShapedDate(value)) return;

    const problem: DateProblem | undefined = !isRealCalendarDay(value)
      ? 'impossible-day'
      : isZoneLessDateTime(value)
        ? 'missing-zone'
        : undefined;

    if (problem !== undefined) findings.push({ field: key, value, line: index + 2, problem });
  });

  return findings;
}
