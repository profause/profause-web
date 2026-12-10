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
 * A text-level reader can answer "nothing wrong" about lines it never really
 * understood, and every such line is a hole, so each is handled rather than assumed
 * away. Four of them are structural: a UTF-8 BOM before the opening `---` (D2), the
 * closing fence ending the file, a quoted key (both F1), and any line indented deeper
 * than the frontmatter's own mapping — which is both a block scalar's text (D3) and a
 * nested mapping's key (F2), and is why neither is read as a field.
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
 * `findDateProblems` — not at byte 0. Windows editors write a BOM, and an anchor
 * that never matched one made the whole file invisible to this audit while the
 * YAML parser tolerated it: the impossible date inside built green.
 *
 * The closing fence may be the last thing in the file: an editor that does not end
 * the file with a newline is still a valid entry, and requiring `\n` after the
 * closing `---` skipped the whole file — the same "audit saw nothing" failure as
 * the BOM, from a different direction.
 */
const FRONTMATTER_BLOCK = /^---(?:\r?\n([\s\S]*?))?\r?\n---(?:\r?\n|$)/;

/**
 * A mapping key and its value. The key may be plain, double-quoted or single-quoted
 * — `"publishedAt": 2026-02-30` is a key to any YAML parser, and a pattern that only
 * knew plain keys read that line as "not a field" and let the date through.
 */
const KEY_LINE = /^(\s*)(?:"([^"]*)"|'([^']*)'|([\w.-]+))\s*:\s*(.*?)$/;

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

  /**
   * The indentation of the frontmatter's own mapping: the least-indented real line,
   * ignoring blanks and comments. A line indented deeper than this is a nested
   * value, never a field — see the `indent !== baseIndent` guard below.
   */
  const baseIndent = lines.reduce((minimum, line) => {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) return minimum;

    return Math.min(minimum, line.length - line.trimStart().length);
  }, Number.POSITIVE_INFINITY);

  lines.forEach((line, index) => {
    const indent = line.length - line.trimStart().length;

    // D3 and F2 are the same rule seen twice: a field is a line at the block's base
    // indentation, and nothing deeper is one. Content of `description: |` is text, so
    // an author's note starting `publishedAt:` was not a field (D3), and a key inside
    // `seo:` was not one either — reading it as one failed a valid entry (F2).
    if (indent !== baseIndent) return;

    const match = KEY_LINE.exec(line);
    if (match === null) return;

    const key = match[2] ?? match[3] ?? match[4] ?? '';
    const value = authoredValue(match[5] ?? '');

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
