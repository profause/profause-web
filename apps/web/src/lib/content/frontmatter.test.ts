import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { findImpossibleDates } from './frontmatter';

/**
 * The audit exists because of one measured gap: `publishedAt: 2026-02-30` written
 * **unquoted** reaches the schema as `2026-03-02` and the build passes, while the
 * quoted spelling fails it. These tests pin the audit's behaviour on constructed
 * frontmatter and then run it over the real `src/content/**` tree, so shipped
 * content is covered by the gate as well.
 */

const contentRoot = fileURLToPath(new URL('../../content', import.meta.url));

function entry(frontmatter: string): string {
  return `---\n${frontmatter}\n---\n\nBody.\n`;
}

function collectContentFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry_) => {
    const path = join(directory, entry_.name);
    if (entry_.isDirectory()) return collectContentFiles(path);

    return /\.mdx?$/.test(entry_.name) ? [path] : [];
  });
}

describe('frontmatter date audit', () => {
  it('flags an unquoted impossible date, the shape YAML silently rolls forward', () => {
    const findings = findImpossibleDates(
      entry("title: 'x'\npublishedAt: 2026-02-30\ndraft: true"),
    );

    expect(findings).toEqual([{ field: 'publishedAt', value: '2026-02-30', line: 3 }]);
  });

  it('flags the quoted spelling of the same mistake', () => {
    // The build already rejects this one; the audit finding makes the report
    // independent of which spelling the author used.
    expect(findImpossibleDates(entry("publishedAt: '2026-02-30'"))).toEqual([
      { field: 'publishedAt', value: '2026-02-30', line: 2 },
    ]);
    expect(findImpossibleDates(entry('publishedAt: "2026-02-30"'))).toEqual([
      { field: 'publishedAt', value: '2026-02-30', line: 2 },
    ]);
  });

  it('flags an impossible day in both date-time spellings', () => {
    expect(findImpossibleDates(entry('publishedAt: 2026-02-30T10:00:00Z'))[0]?.value).toBe(
      '2026-02-30T10:00:00Z',
    );
    expect(findImpossibleDates(entry('publishedAt: 2026-02-30 10:00:00Z'))[0]?.value).toBe(
      '2026-02-30 10:00:00Z',
    );
    expect(findImpossibleDates(entry('publishedAt: 2026-13-45T10:00:00Z'))).toHaveLength(1);
  });

  it('covers every date field in the two schemas', () => {
    const findings = findImpossibleDates(
      entry(
        [
          'title: x',
          'publishedAt: 2026-02-30',
          'updatedAt: 2026-04-31',
          'startDate: 2026-06-31',
          'endDate: 2026-09-31',
        ].join('\n'),
      ),
    );

    expect(findings.map((finding) => finding.field)).toEqual([
      'publishedAt',
      'updatedAt',
      'startDate',
      'endDate',
    ]);
    expect(findings.map((finding) => finding.line)).toEqual([3, 4, 5, 6]);
  });

  it('accepts real dates in every spelling, including a leap day that exists', () => {
    for (const frontmatter of [
      'publishedAt: 2026-02-28',
      'publishedAt: 2028-02-29',
      'publishedAt: 2026-12-31',
      "publishedAt: '2026-11-18'",
      'publishedAt: 2026-11-18T10:30:00Z',
      'publishedAt: 2026-11-18 10:30:00Z',
      'publishedAt: 2026-03-01T00:30:00+02:00',
    ]) {
      expect(findImpossibleDates(entry(frontmatter)), `expected ${frontmatter} to be accepted`).toEqual(
        [],
      );
    }
  });

  it('ignores a trailing YAML comment and indentation', () => {
    expect(findImpossibleDates(entry('publishedAt: 2026-02-30 # a note'))[0]?.value).toBe('2026-02-30');
    expect(findImpossibleDates(entry('  publishedAt: 2026-02-30'))).toHaveLength(1);
  });

  it('leaves a non-ISO value to the schema, which fails the build naming the field', () => {
    // 'March 5, 2026' is a string to the schema, so the build rejects it; the audit
    // must not report it twice or claim a calendar problem it cannot describe.
    expect(findImpossibleDates(entry('publishedAt: March 5, 2026'))).toEqual([]);
  });

  it('ignores a body that has no frontmatter or a date outside it', () => {
    expect(findImpossibleDates('Body only.\n')).toEqual([]);
    expect(
      findImpossibleDates(entry('title: x').replace('Body.', 'publishedAt: 2026-02-30')),
    ).toEqual([]);
  });

  it('finds nothing impossible in any shipped content entry', () => {
    const files = collectContentFiles(contentRoot);

    expect(files.length).toBeGreaterThanOrEqual(5);

    const problems = files.flatMap((file) =>
      findImpossibleDates(readFileSync(file, 'utf8')).map(
        (finding) => `${file}:${finding.line} ${finding.field}: ${finding.value}`,
      ),
    );

    expect(problems).toEqual([]);
  });
});
