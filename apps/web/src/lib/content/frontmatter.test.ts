import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DateAuditError, findDateProblems } from './frontmatter';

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
    const findings = findDateProblems(entry("title: 'x'\npublishedAt: 2026-02-30\ndraft: true"));

    expect(findings).toEqual([
      { field: 'publishedAt', value: '2026-02-30', line: 3, problem: 'impossible-day' },
    ]);
  });

  it('flags the quoted spelling of the same mistake', () => {
    // The build already rejects this one; the audit finding makes the report
    // independent of which spelling the author used.
    expect(findDateProblems(entry("publishedAt: '2026-02-30'"))).toEqual([
      { field: 'publishedAt', value: '2026-02-30', line: 2, problem: 'impossible-day' },
    ]);
    expect(findDateProblems(entry('publishedAt: "2026-02-30"'))).toEqual([
      { field: 'publishedAt', value: '2026-02-30', line: 2, problem: 'impossible-day' },
    ]);
  });

  it('flags an impossible day in both date-time spellings', () => {
    expect(findDateProblems(entry('publishedAt: 2026-02-30T10:00:00Z'))[0]?.value).toBe(
      '2026-02-30T10:00:00Z',
    );
    expect(findDateProblems(entry('publishedAt: 2026-02-30 10:00:00Z'))[0]?.value).toBe(
      '2026-02-30 10:00:00Z',
    );
    expect(findDateProblems(entry('publishedAt: 2026-13-45T10:00:00Z'))).toHaveLength(1);
  });

  it('covers every date field in the two schemas', () => {
    const findings = findDateProblems(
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
      'publishedAt: 2028-2-29',
      'publishedAt: 2026-2-28',
      'publishedAt: 2026-12-31',
      "publishedAt: '2026-11-18'",
      'publishedAt: 2026-11-18T10:30:00Z',
      'publishedAt: 2026-11-18 10:30:00Z',
      'publishedAt: 2026-03-01T00:30:00+02:00',
    ]) {
      expect(
        findDateProblems(entry(frontmatter)),
        `expected ${frontmatter} to be accepted`,
      ).toEqual([]);
    }
  });

  it('ignores a trailing YAML comment and indentation', () => {
    expect(findDateProblems(entry('publishedAt: 2026-02-30 # a note'))[0]?.value).toBe(
      '2026-02-30',
    );
    expect(findDateProblems(entry('  publishedAt: 2026-02-30'))).toHaveLength(1);
    // Two shapes that are *not* holes, kept because a control is worth as much as a
    // finding: a space before the colon is still the same key to the parser.
    expect(findDateProblems(entry('publishedAt : 2026-02-30'))).toEqual([
      { field: 'publishedAt', value: '2026-02-30', line: 2, problem: 'impossible-day' },
    ]);
  });

  it('flags a timestamp with no zone designator, which the schema cannot see once it is a Date (D4)', () => {
    // Unquoted, YAML turns this into a Date interpreted in the build machine's zone,
    // so the schema's own zone rule never runs. The written value is the only
    // evidence, and a build that produced 10:00Z on one machine and 01:00Z on
    // another is a build that cannot be reproduced.
    expect(findDateProblems(entry('publishedAt: 2026-11-18T10:00:00'))).toEqual([
      { field: 'publishedAt', value: '2026-11-18T10:00:00', line: 2, problem: 'missing-zone' },
    ]);
    expect(findDateProblems(entry('publishedAt: 2026-11-18 10:00:00'))[0]?.problem).toBe(
      'missing-zone',
    );
  });

  it('does not flag a timestamp that carries a zone', () => {
    expect(findDateProblems(entry('publishedAt: 2026-11-18T10:00:00Z'))).toEqual([]);
    expect(findDateProblems(entry('publishedAt: 2026-11-18T10:00:00+02:00'))).toEqual([]);
    expect(findDateProblems(entry('publishedAt: 2026-11-18 10:00:00Z'))).toEqual([]);
  });

  it('reports the impossible day rather than the missing zone when both are wrong', () => {
    expect(findDateProblems(entry('publishedAt: 2026-02-30T10:00:00'))[0]?.problem).toBe(
      'impossible-day',
    );
  });

  it('sees the frontmatter of a file saved with a UTF-8 BOM', () => {
    // Windows editors write a BOM. The `^---` anchor matched byte 0, so a
    // BOM-prefixed file produced no findings at all and the unquoted impossible
    // date it contained built green — the audit answering "nothing wrong" about a
    // file it never read.
    expect(findDateProblems(`\uFEFF${entry('publishedAt: 2026-02-30')}`)).toEqual([
      { field: 'publishedAt', value: '2026-02-30', line: 2, problem: 'impossible-day' },
    ]);
  });

  it('ignores a date-shaped line that is content of a block scalar', () => {
    // `description: |` runs until the indentation drops back. A note that happens
    // to start `publishedAt:` is text, and the entry below is valid — flagging it
    // failed a build that had nothing wrong with it.
    const frontmatter = [
      'title: x',
      'description: |',
      '  a note for authors:',
      '  publishedAt: 2026-02-30',
      'publishedAt: 2026-11-18',
    ].join('\n');

    expect(findDateProblems(entry(frontmatter))).toEqual([]);
  });

  it('resumes auditing at the first mapping line after a block scalar', () => {
    const frontmatter = [
      'description: |',
      '  publishedAt: 2026-02-30',
      'publishedAt: 2026-02-30',
    ].join('\n');

    expect(findDateProblems(entry(frontmatter))).toEqual([
      { field: 'publishedAt', value: '2026-02-30', line: 4, problem: 'impossible-day' },
    ]);
  });

  it('recognises folded, stripped, kept and explicitly indented block scalars', () => {
    for (const indicator of ['>', '|-', '>+', '|2', '>-2', '|+']) {
      const frontmatter = [
        `description: ${indicator}`,
        '  publishedAt: 2026-02-30',
        'title: x',
      ].join('\n');

      expect(findDateProblems(entry(frontmatter)), `indicator ${indicator}`).toEqual([]);
    }
  });

  it('leaves a non-ISO value to the schema, which fails the build naming the field', () => {
    // 'March 5, 2026' is a string to the schema, so the build rejects it; the audit
    // must not report it twice or claim a calendar problem it cannot describe.
    expect(findDateProblems(entry('publishedAt: March 5, 2026'))).toEqual([]);
  });

  it('ignores a body that has no frontmatter or a date outside it', () => {
    expect(findDateProblems('Body only.\n')).toEqual([]);
    expect(findDateProblems(entry('title: x').replace('Body.', 'publishedAt: 2026-02-30'))).toEqual(
      [],
    );
  });

  it('reads frontmatter whose closing fence ends the file (F1)', () => {
    // An editor that does not write a final newline is still a valid entry. Demanding
    // `\n` after the closing `---` skipped the whole file, so the impossible date
    // inside built green — the BOM failure from a different direction.
    const withoutTrailingNewline = '---\ntitle: x\npublishedAt: 2026-02-30\n---';

    expect(findDateProblems(withoutTrailingNewline)).toEqual([
      { field: 'publishedAt', value: '2026-02-30', line: 3, problem: 'impossible-day' },
    ]);
    // A body after the closing fence makes no difference either way.
    expect(findDateProblems(`---\npublishedAt: 2026-02-30\n---\n\nBody.\n`)).toHaveLength(1);
  });

  it('reads a quoted mapping key as a key (F1)', () => {
    // `"publishedAt": ...` is a key to any YAML parser. A pattern that only knew plain
    // keys called that line "not a field", and the day moved in silence.
    for (const quoted of ['"publishedAt": 2026-02-30', "'publishedAt': 2026-02-30"]) {
      expect(findDateProblems(entry(quoted)), quoted).toEqual([
        { field: 'publishedAt', value: '2026-02-30', line: 2, problem: 'impossible-day' },
      ]);
    }
  });

  it('flags an impossible day in a lowercase-t, tab or multi-space timestamp (F1)', () => {
    // The old shape test knew `T` and one space; the parser accepts `t`, tabs and runs
    // of spaces, so those spellings reached the schema as an already-rolled `Date`.
    for (const value of [
      '2026-02-30t10:00:00Z',
      '2026-02-30\t10:00:00Z',
      '2026-02-30   10:00:00Z',
      '2026-2-30', // one-digit month: `{1,2}` to the parser, so a Date to it
      '2026-2-29', // the same hole in its second shape: an impossible leap day
    ]) {
      expect(findDateProblems(entry(`publishedAt: ${value}`)), value).toEqual([
        { field: 'publishedAt', value, line: 2, problem: 'impossible-day' },
      ]);
    }
  });

  it('does not call a timestamp zone-less when it carries a bare-hour offset (F3)', () => {
    // `+2`, `+02` and `-5` name one instant; the old hand-kept zone pattern only knew
    // `Z` and `±HH:MM`, so these failed the build for carrying no zone they did carry.
    for (const value of [
      '2026-11-18T10:30:00+2',
      '2026-11-18T10:30:00+02',
      '2026-11-18T10:30:00-5',
      '2026-11-18T10:30:00-05:00',
      '2026-11-18T10:30:00+05:30',
      '2026-11-18T10:30:00Z',
    ]) {
      expect(findDateProblems(entry(`publishedAt: ${value}`)), value).toEqual([]);
    }
  });

  it('ignores a nested mapping key, which is not a frontmatter field (F2)', () => {
    // A nested `seo:` block is a value of a field, not a field of the entry. Reading
    // `  publishedAt: 2026-02-30` inside it as the article's date failed a valid entry.
    const nested = [
      'title: x',
      'seo:',
      '  publishedAt: 2026-02-30',
      '  description: 2026-04-31',
      'publishedAt: 2026-11-18',
    ].join('\n');

    expect(findDateProblems(entry(nested))).toEqual([]);
  });

  it('still flags a real field that sits next to a nested mapping (F2)', () => {
    // The nesting rule must not blind the audit: a genuine field at the block's base
    // indentation is audited exactly as before.
    const frontmatter = ['seo:', '  publishedAt: 2026-02-30', 'publishedAt: 2026-02-30'].join('\n');

    expect(findDateProblems(entry(frontmatter))).toEqual([
      { field: 'publishedAt', value: '2026-02-30', line: 4, problem: 'impossible-day' },
    ]);
  });

  it('reads every way of writing the same field, because the parser does (FIND-1b)', () => {
    // Six shapes built green with the day moved to 2 March while the audit read text
    // with a line model: a flow mapping, a value on the next line, a `!!timestamp` tag,
    // an anchor, a closing fence with a trailing space, and a root merge key. The tree
    // decides what a field is now, so each is the same test with the same expectation.
    const shapes: Record<string, (value: string) => string> = {
      'flow mapping': (value) => `---\n{title: x, publishedAt: ${value}}\n---\n\nBody.\n`,
      'next-line value': (value) => `---\ntitle: x\npublishedAt:\n  ${value}\n---\n\nBody.\n`,
      'timestamp tag': (value) =>
        `---\ntitle: x\npublishedAt: !!timestamp ${value}\n---\n\nBody.\n`,
      anchor: (value) => `---\ntitle: x\npublishedAt: &d ${value}\n---\n\nBody.\n`,
      'trailing space after the closing fence': (value) =>
        `---\ntitle: x\npublishedAt: ${value}\n--- \n\nBody.\n`,
    };

    for (const [name, source] of Object.entries(shapes)) {
      const findings = findDateProblems(source('2026-02-30'));

      expect(findings, name).toEqual([
        {
          field: 'publishedAt',
          value: '2026-02-30',
          line: expect.any(Number),
          problem: 'impossible-day',
        },
      ]);
      expect(findings[0]?.line, name).toBeGreaterThanOrEqual(2);
      // The control for the same shape: a real day is accepted, so the finding above is
      // the date and not the way it was written.
      expect(findDateProblems(source('2026-11-18')), name).toEqual([]);
    }
  });

  it('names the real line for a flow mapping and for a next-line value', () => {
    // Ranges point into the frontmatter text, so a line has to be derived from where
    // that text starts — otherwise the message names a line in a different document.
    expect(
      findDateProblems('---\n{title: x, publishedAt: 2026-02-30}\n---\n\nBody.\n')[0]?.line,
    ).toBe(2);
    expect(
      findDateProblems('---\ntitle: x\npublishedAt:\n  2026-02-30\n---\n\nBody.\n')[0]?.line,
    ).toBe(4);
  });

  it('fails closed on a root merge key instead of auditing nothing', () => {
    // `<<: { publishedAt: 2026-02-30 }` with `merge: true` hands the schema a rolled
    // Date and leaves the walk with one item whose value is a map — a silent pass, which
    // is the one answer this audit must never give. No entry needs a merge key.
    const source = '---\n<<: {title: probe, publishedAt: 2026-02-30}\ndraft: true\n---\n\nBody.\n';

    expect(() => findDateProblems(source)).toThrow(/YAML merge key/);
    // The line travels with the refusal so the loader can name `file:line` (F18) instead
    // of the auditor's own source, which is what the build log used to show.
    try {
      findDateProblems(source);
    } catch (error) {
      expect(error).toBeInstanceOf(DateAuditError);
      expect((error as DateAuditError).line).toBe(2);
    }
  });

  it('audits an anchored date once, at the field that carries it, not at the alias', () => {
    // The alias's written text is `*d`, not a timestamp; auditing it could only invent a
    // line. The anchored field is a root item of its own and is audited there.
    const findings = findDateProblems(
      '---\ntitle: x\npublishedAt: &d 2026-02-30\nupdatedAt: *d\n---\n\nBody.\n',
    );

    expect(findings).toEqual([
      { field: 'publishedAt', value: '2026-02-30', line: 3, problem: 'impossible-day' },
    ]);
  });

  it('finds nothing impossible in any shipped content entry', () => {
    const files = collectContentFiles(contentRoot);

    expect(files.length).toBeGreaterThanOrEqual(5);

    const problems = files.flatMap((file) =>
      findDateProblems(readFileSync(file, 'utf8')).map(
        (finding) => `${file}:${finding.line} ${finding.field}: ${finding.value}`,
      ),
    );

    expect(problems).toEqual([]);
  });
});
