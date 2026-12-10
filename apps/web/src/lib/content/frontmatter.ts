import { isIsoShapedDate, parseIsoDate } from './schemas';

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
 */

/** The date fields declared by the blog and project schemas (docs/ARCHITECTURE.md §5). */
export const DATE_FIELDS = ['publishedAt', 'updatedAt', 'startDate', 'endDate'] as const;

export type DateField = (typeof DATE_FIELDS)[number];

export interface ImpossibleDateFinding {
  field: DateField;
  /** The value as authored, with surrounding quotes removed. */
  value: string;
  /** 1-based line number inside the file. */
  line: number;
}

const FRONTMATTER_BLOCK = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/;

const FIELD_LINE = new RegExp(String.raw`^\s*(${DATE_FIELDS.join('|')})\s*:\s*(.*?)$`);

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
 * Every date field in the file's frontmatter whose written value is an ISO-shaped
 * date for a day that does not exist. Empty for a well-formed entry.
 */
export function findImpossibleDates(source: string): ImpossibleDateFinding[] {
  const block = FRONTMATTER_BLOCK.exec(source);
  if (block === null) return [];

  const findings: ImpossibleDateFinding[] = [];
  const lines = (block[1] ?? '').split(/\r?\n/);

  lines.forEach((text, index) => {
    const match = FIELD_LINE.exec(text);
    if (match === null) return;

    const [, field, rawValue = ''] = match as unknown as [DateField, DateField, string];
    const value = authoredValue(rawValue);

    // A value that is not ISO-shaped is the schema's problem, not this audit's:
    // the schema rejects it in the build with a message naming the field.
    if (!isIsoShapedDate(value) || parseIsoDate(value) !== undefined) return;

    findings.push({ field, value, line: index + 2 });
  });

  return findings;
}
