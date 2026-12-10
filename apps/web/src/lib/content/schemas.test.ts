import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
// Undeclared on purpose. This is Astro's own copy of the frontmatter parser, and the
// dependency that matters is the one the build loads — declaring `@astrojs/internal-
// helpers` here would invite npm to install a second copy at a version of our choosing,
// which is exactly what the same-tree assertion below exists to prevent. If Astro moves
// the parser, that assertion fails and points at re-copying the production.
import { parseFrontmatter } from '@astrojs/internal-helpers/frontmatter';
import {
  blogFrontmatterSchema,
  projectFrontmatterSchema,
  parseIsoDate,
  YAML_TIMESTAMP,
  type BlogFrontmatter,
  type ProjectFrontmatter,
} from './schemas';

/**
 * Each rule in `schemas.ts` is pinned from both sides: a valid entry that must be
 * accepted and the invalid input that must be rejected. A suite that only parses
 * valid entries reports success while enforcing nothing, so every `describe` below
 * carries at least one case that must fail, and where the failure is worth
 * reporting to an author it asserts the field path too.
 */

const validBlog = {
  title: 'Reading time is a guess',
  description: 'Every site invents a words-per-minute number.',
  publishedAt: '2026-11-18',
  author: 'profause',
  tags: ['content-pipeline', 'astro'],
  category: 'content',
  draft: false,
} satisfies Record<string, unknown>;

const validProject = {
  title: 'Review desk',
  summary: 'Scheduled ingestion, dedupe and an approval queue.',
  stack: ['TypeScript', 'Cloud Functions'],
  startDate: '2026-03-01',
  featured: true,
  draft: false,
} satisfies Record<string, unknown>;

function firstIssuePath(result: {
  success: boolean;
  error?: { issues: Array<{ path: PropertyKey[] }> };
}) {
  return result.error?.issues[0]?.path.join('.');
}

const appRoot = fileURLToPath(new URL('../../..', import.meta.url)); // apps/web
const SCHEMA_MODULE = './src/lib/content/schemas.ts';

/**
 * Parse one value in a child process with a specific `TZ`. The calendar is not the
 * only timezone-dependent thing here: a timestamp with no zone designator is local
 * time, so the only way to show that the schema's answer does not depend on the
 * machine is to ask three machines (D4).
 */
function parseDateInTimeZone(timezone: string, value: string): string {
  const script = `
    import { blogFrontmatterSchema } from '${SCHEMA_MODULE}';
    const entry = { title: 'x', description: 'x', author: 'x', tags: [], category: 'x', draft: false,
      publishedAt: ${JSON.stringify(value)} };
    const result = blogFrontmatterSchema.safeParse(entry);
    console.log(result.success ? result.data.publishedAt.toISOString() : 'rejected');
  `;

  return execFileSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: appRoot,
    env: { ...process.env, TZ: timezone },
    encoding: 'utf8',
  }).trim();
}

const TIMEZONES = ['UTC', 'America/New_York', 'Asia/Tokyo'] as const;

describe('blog frontmatter', () => {
  it('accepts a complete entry and normalizes the dates', () => {
    const parsed = blogFrontmatterSchema.parse({ ...validBlog, updatedAt: '2026-11-26' });

    expect(parsed.publishedAt).toBeInstanceOf(Date);
    expect(parsed.publishedAt.toISOString()).toBe('2026-11-18T00:00:00.000Z');
    expect(parsed.updatedAt?.toISOString()).toBe('2026-11-26T00:00:00.000Z');
  });

  it('accepts a date that YAML already parsed into a Date object', () => {
    // An unquoted `publishedAt: 2026-11-18` reaches the schema as a Date, a quoted
    // one as a string; both spellings have to work or the schema is a coin flip.
    const parsed = blogFrontmatterSchema.parse({
      ...validBlog,
      publishedAt: new Date('2026-11-18'),
    });

    expect(parsed.publishedAt.toISOString()).toBe('2026-11-18T00:00:00.000Z');
  });

  it('rejects a missing title and names the field', () => {
    const { title: _title, ...withoutTitle } = validBlog;
    const result = blogFrontmatterSchema.safeParse(withoutTitle);

    expect(result.success).toBe(false);
    expect(firstIssuePath(result)).toBe('title');
  });

  it('rejects a whitespace-only title', () => {
    const result = blogFrontmatterSchema.safeParse({ ...validBlog, title: '   ' });

    expect(result.success).toBe(false);
    expect(firstIssuePath(result)).toBe('title');
  });

  it('rejects a missing description', () => {
    const { description: _description, ...withoutDescription } = validBlog;
    const result = blogFrontmatterSchema.safeParse(withoutDescription);

    expect(result.success).toBe(false);
    expect(firstIssuePath(result)).toBe('description');
  });

  it('enforces the documented 200-character description limit', () => {
    expect(
      blogFrontmatterSchema.safeParse({ ...validBlog, description: 'x'.repeat(200) }).success,
    ).toBe(true);

    const result = blogFrontmatterSchema.safeParse({ ...validBlog, description: 'x'.repeat(201) });

    expect(result.success).toBe(false);
    expect(firstIssuePath(result)).toBe('description');
  });

  it('rejects a date the author wrote as prose, with an actionable message', () => {
    const result = blogFrontmatterSchema.safeParse({
      ...validBlog,
      publishedAt: 'the eighteenth of November',
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe(
      'expected a date such as 2026-11-18, or a timestamp with a timezone such as 2026-11-18T10:30:00Z',
    );
    expect(firstIssuePath(result)).toBe('publishedAt');
  });

  it('rejects a day that does not exist rather than rolling it forward', () => {
    // `new Date('2026-02-30')` in V8 normalizes to 2 March, so an ISO-shaped but
    // impossible date has to be caught by the schema, not silently reinterpreted.
    const result = blogFrontmatterSchema.safeParse({ ...validBlog, publishedAt: '2026-02-30' });

    expect(result.success).toBe(false);
    expect(firstIssuePath(result)).toBe('publishedAt');
  });

  it('rejects an impossible calendar day in the date-time form too', () => {
    // The first version of this schema only guarded the date-only branch, so the
    // same impossible day written as a timestamp rolled to 2 March and the build
    // passed. Both time spellings YAML accepts are covered: `T` and a space.
    for (const publishedAt of [
      '2026-02-30T10:00:00Z',
      '2026-02-30 10:00:00Z',
      '2026-13-45T10:00:00Z',
    ]) {
      const result = blogFrontmatterSchema.safeParse({ ...validBlog, publishedAt });

      expect(result.success, `expected ${publishedAt} to be rejected`).toBe(false);
      expect(firstIssuePath(result)).toBe('publishedAt');
    }
  });

  it('accepts a date-time and keeps the time of day', () => {
    const parsed = blogFrontmatterSchema.parse({
      ...validBlog,
      publishedAt: '2026-11-18T10:30:00Z',
    });

    expect(parsed.publishedAt.toISOString()).toBe('2026-11-18T10:30:00.000Z');
  });

  it('accepts a space-separated date-time', () => {
    const parsed = blogFrontmatterSchema.parse({
      ...validBlog,
      publishedAt: '2026-11-18 10:30:00Z',
    });

    expect(parsed.publishedAt.toISOString()).toBe('2026-11-18T10:30:00.000Z');
  });

  it('rejects a one-digit month or day that does not exist, and accepts the one that does (F1)', () => {
    // The parser's production takes `{1,2}` digits for month and day, so `2026-2-30`
    // is a `Date` to it — 2 March — while a `\d{2}` shape test called the same text
    // "not a date" and left the day to V8. One character shorter, same silent shift.
    expect(
      blogFrontmatterSchema.safeParse({ ...validBlog, publishedAt: '2026-2-30' }).success,
    ).toBe(false);
    expect(
      blogFrontmatterSchema.safeParse({ ...validBlog, publishedAt: '2026-13-45' }).success,
    ).toBe(false);
    expect(
      blogFrontmatterSchema
        .parse({ ...validBlog, publishedAt: '2026-02-3' })
        .publishedAt.toISOString(),
    ).toBe('2026-02-03T00:00:00.000Z');
  });

  it('accepts every separator the parser accepts: lowercase t, a tab, several spaces (F1)', () => {
    for (const publishedAt of [
      '2026-11-18t10:30:00Z',
      '2026-11-18\t10:30:00Z',
      '2026-11-18   10:30:00Z',
    ]) {
      expect(
        blogFrontmatterSchema.parse({ ...validBlog, publishedAt }).publishedAt.toISOString(),
        publishedAt,
      ).toBe('2026-11-18T10:30:00.000Z');
    }
  });

  it('accepts every zone form the parser accepts, including a bare hour (F3)', () => {
    // `+2`, `+02` and `-5` carry a zone; the old hand-kept zone pattern only knew
    // `±HH:MM`, so these built as "has no timezone" — a false failure on values that
    // name one instant no matter who builds them.
    for (const [publishedAt, expected] of [
      ['2026-11-18T10:30:00+2', '2026-11-18T08:30:00.000Z'],
      ['2026-11-18T10:30:00+02', '2026-11-18T08:30:00.000Z'],
      ['2026-11-18T10:30:00-5', '2026-11-18T15:30:00.000Z'],
      ['2026-11-18T10:30:00-05:00', '2026-11-18T15:30:00.000Z'],
      ['2026-11-18T10:30:00+05:30', '2026-11-18T05:00:00.000Z'],
    ] as const) {
      expect(
        blogFrontmatterSchema.parse({ ...validBlog, publishedAt }).publishedAt.toISOString(),
        publishedAt,
      ).toBe(expected);
    }
  });

  it('rejects `+0200`, which the parser does not read as a timestamp either', () => {
    // No colon form is in the production, so YAML hands this over as a string. The
    // schema rejects it with the same actionable message rather than pretending to a
    // zone it cannot read: an author gets told which line to fix.
    const result = blogFrontmatterSchema.safeParse({
      ...validBlog,
      publishedAt: '2026-11-18T10:30:00+0200',
    });

    expect(result.success).toBe(false);
    expect(firstIssuePath(result)).toBe('publishedAt');
  });

  it('truncates fractional seconds the way the parser truncates them', () => {
    expect(
      blogFrontmatterSchema
        .parse({ ...validBlog, publishedAt: '2026-11-18T10:30:00.5Z' })
        .publishedAt.toISOString(),
    ).toBe('2026-11-18T10:30:00.500Z');
    expect(
      blogFrontmatterSchema
        .parse({ ...validBlog, publishedAt: '2026-11-18T10:30:00.123456Z' })
        .publishedAt.toISOString(),
    ).toBe('2026-11-18T10:30:00.123Z');
  });

  it('accepts a date-time with a UTC offset, whose UTC day differs from the written day', () => {
    // The calendar guard has to validate the day the author wrote, not the UTC day
    // it converts to: 00:30 at +02:00 is 22:30 the previous day in UTC.
    const parsed = blogFrontmatterSchema.parse({
      ...validBlog,
      publishedAt: '2026-03-01T00:30:00+02:00',
    });

    expect(parsed.publishedAt.toISOString()).toBe('2026-02-28T22:30:00.000Z');
  });

  it('rejects a leap day that does not exist but accepts the one that does', () => {
    expect(
      blogFrontmatterSchema.safeParse({ ...validBlog, publishedAt: '2026-02-29' }).success,
    ).toBe(false);
    expect(
      blogFrontmatterSchema.safeParse({ ...validBlog, publishedAt: '2028-02-29' }).success,
    ).toBe(true);
    expect(
      blogFrontmatterSchema.safeParse({ ...validBlog, publishedAt: '2026-04-31' }).success,
    ).toBe(false);
    expect(
      blogFrontmatterSchema.safeParse({ ...validBlog, publishedAt: '2026-12-31' }).success,
    ).toBe(true);
    // The one-digit spelling is the same hole in a second shape: `2026-2-29` is a
    // `Date` to the parser (1 March), so the leap-day rule has to see it too.
    expect(
      blogFrontmatterSchema.safeParse({ ...validBlog, publishedAt: '2026-2-29' }).success,
    ).toBe(false);
    expect(
      blogFrontmatterSchema.safeParse({ ...validBlog, publishedAt: '2028-2-29' }).success,
    ).toBe(true);
  });

  it('rejects a bare number that coercion would have read as an epoch millisecond', () => {
    const result = blogFrontmatterSchema.safeParse({ ...validBlog, publishedAt: 2026 });

    expect(result.success).toBe(false);
    expect(firstIssuePath(result)).toBe('publishedAt');
  });

  it('defaults a missing draft flag to true', () => {
    // The safe default: an entry that forgets `draft` is not published.
    const { draft: _draft, ...withoutDraft } = validBlog;
    const parsed = blogFrontmatterSchema.parse(withoutDraft);

    expect(parsed.draft).toBe(true);
  });

  it('rejects a quoted draft flag, which YAML leaves as a truthy string', () => {
    // `draft: "no"` is a String, and a String is truthy — the classic way an
    // unfinished post goes live.
    expect(blogFrontmatterSchema.safeParse({ ...validBlog, draft: 'no' }).success).toBe(false);
    expect(blogFrontmatterSchema.safeParse({ ...validBlog, draft: 'false' }).success).toBe(false);
  });

  it('rejects a missing category and a missing author', () => {
    const { category: _category, ...withoutCategory } = validBlog;
    const { author: _author, ...withoutAuthor } = validBlog;

    expect(firstIssuePath(blogFrontmatterSchema.safeParse(withoutCategory))).toBe('category');
    expect(firstIssuePath(blogFrontmatterSchema.safeParse(withoutAuthor))).toBe('author');
  });

  it('rejects an empty tag and a non-string tag', () => {
    expect(blogFrontmatterSchema.safeParse({ ...validBlog, tags: [''] }).success).toBe(false);
    expect(blogFrontmatterSchema.safeParse({ ...validBlog, tags: [42] }).success).toBe(false);
  });

  it('accepts a tag taxonomy term with punctuation instead of slugifying it away', () => {
    // Taxonomy terms stay as authored; the URL slug is derived later, so `C#` and
    // `AI & ML` must survive validation unchanged.
    const parsed = blogFrontmatterSchema.parse({ ...validBlog, tags: ['C#', 'AI & ML'] });

    expect(parsed.tags).toEqual(['C#', 'AI & ML']);
  });

  it('rejects an updatedAt earlier than publishedAt', () => {
    const result = blogFrontmatterSchema.safeParse({ ...validBlog, updatedAt: '2026-11-01' });

    expect(result.success).toBe(false);
    expect(firstIssuePath(result)).toBe('updatedAt');
  });

  it('accepts an updatedAt on the same day as publishedAt', () => {
    expect(blogFrontmatterSchema.safeParse({ ...validBlog, updatedAt: '2026-11-18' }).success).toBe(
      true,
    );
  });

  it('accepts a site-relative cover image and an absolute http(s) one', () => {
    expect(
      blogFrontmatterSchema.safeParse({ ...validBlog, coverImage: '/images/blog/a.webp' }).success,
    ).toBe(true);
    expect(
      blogFrontmatterSchema.safeParse({
        ...validBlog,
        coverImage: 'https://cdn.example.com/a.webp',
      }).success,
    ).toBe(true);
  });

  it('rejects a cover image that is not site-relative or http(s)', () => {
    for (const coverImage of [
      'images/blog/a.webp', // no leading slash: resolves against the current URL
      '//cdn.example.com/a.webp', // protocol-relative
      'javascript:alert(1)',
      'data:image/png;base64,AAAA',
      'ftp://cdn.example.com/a.webp',
    ]) {
      expect(
        blogFrontmatterSchema.safeParse({ ...validBlog, coverImage }).success,
        `expected coverImage ${coverImage} to be rejected`,
      ).toBe(false);
    }
  });

  it('rejects a timestamp with no zone designator in any timezone (D4)', () => {
    // `2026-11-18T10:00:00` names no zone, so the file does not say which instant it
    // means. The measured detail that makes this a rejection rather than a warning:
    // the parser's own `resolve` calls `Date.UTC`, so an unquoted zone-less timestamp
    // becomes 10:00Z on every machine — silently "UTC" without the author saying so.
    // Three machines agreeing on the rejection is what keeps the answer independent of
    // whoever runs the build, and of what the author probably meant.
    for (const timezone of TIMEZONES) {
      expect(parseDateInTimeZone(timezone, '2026-11-18T10:00:00'), timezone).toBe('rejected');
      expect(parseDateInTimeZone(timezone, '2026-11-18 10:00:00'), timezone).toBe('rejected');
    }
  });

  it('parses a timestamp with a zone to the same instant in any timezone (D4)', () => {
    for (const timezone of TIMEZONES) {
      expect(parseDateInTimeZone(timezone, '2026-11-18T10:00:00Z'), timezone).toBe(
        '2026-11-18T10:00:00.000Z',
      );
      expect(parseDateInTimeZone(timezone, '2026-11-18T10:00:00+02:00'), timezone).toBe(
        '2026-11-18T08:00:00.000Z',
      );
    }
  });

  it('rejects an unknown frontmatter key instead of dropping it silently (D5)', () => {
    // `coverimage` is a real typo: lower-case `i`. The key used to be stripped and
    // the build stayed green with no cover image, which is indistinguishable from a
    // correct run. Zod reports the unrecognised key with an empty issue path, so the
    // message reads oddly; the failure is the point.
    const result = blogFrontmatterSchema.safeParse({
      ...validBlog,
      coverimage: '/images/blog/a.webp',
    });

    expect(result.success).toBe(false);
  });

  it('accepts an empty tag list, which is allowed rather than gated (D6)', () => {
    expect(blogFrontmatterSchema.parse({ ...validBlog, tags: [] }).tags).toEqual([]);
  });

  it('produces the documented output type', () => {
    const parsed: BlogFrontmatter = blogFrontmatterSchema.parse(validBlog);

    expect(parsed.description).toBe(validBlog.description);
  });
});

describe('project frontmatter', () => {
  it('accepts a complete entry', () => {
    const parsed = projectFrontmatterSchema.parse({ ...validProject, endDate: '2026-06-30' });

    expect(parsed.startDate.toISOString()).toBe('2026-03-01T00:00:00.000Z');
    expect(parsed.endDate?.toISOString()).toBe('2026-06-30T00:00:00.000Z');
  });

  it('defaults featured to false and draft to true', () => {
    const { featured: _featured, draft: _draft, ...minimum } = validProject;
    const parsed = projectFrontmatterSchema.parse(minimum);

    expect(parsed.featured).toBe(false);
    expect(parsed.draft).toBe(true);
  });

  it('rejects a missing summary, stack or startDate', () => {
    const { summary: _summary, ...withoutSummary } = validProject;
    const { stack: _stack, ...withoutStack } = validProject;
    const { startDate: _startDate, ...withoutStartDate } = validProject;

    expect(firstIssuePath(projectFrontmatterSchema.safeParse(withoutSummary))).toBe('summary');
    expect(firstIssuePath(projectFrontmatterSchema.safeParse(withoutStack))).toBe('stack');
    expect(firstIssuePath(projectFrontmatterSchema.safeParse(withoutStartDate))).toBe('startDate');
  });

  it('rejects a non-string stack entry', () => {
    expect(
      projectFrontmatterSchema.safeParse({ ...validProject, stack: ['Astro', 7] }).success,
    ).toBe(false);
  });

  it('rejects a quoted featured flag', () => {
    expect(projectFrontmatterSchema.safeParse({ ...validProject, featured: 'yes' }).success).toBe(
      false,
    );
  });

  it('accepts http(s) repository and live URLs and rejects every other scheme', () => {
    expect(
      projectFrontmatterSchema.safeParse({
        ...validProject,
        repoUrl: 'https://github.com/example/repo',
        liveUrl: 'http://example.com',
      }).success,
    ).toBe(true);

    for (const [field, value] of [
      ['repoUrl', 'javascript:alert(1)'],
      ['repoUrl', 'git://github.com/example/repo.git'],
      ['repoUrl', 'github.com/example/repo'],
      ['liveUrl', 'ftp://example.com'],
      ['liveUrl', 'data:text/html,hello'],
    ] as const) {
      expect(
        projectFrontmatterSchema.safeParse({ ...validProject, [field]: value }).success,
        `expected ${field} ${value} to be rejected`,
      ).toBe(false);
    }
  });

  it('pins the two link fields from both sides: http(s) with parts, nothing else (P3-03)', () => {
    // `repoUrl` and `liveUrl` become rendered `href`s on the project detail page, so the
    // question this test answers is "which strings may reach an anchor at all".
    for (const value of [
      'https://github.com/profause/profause-web',
      'https://github.com/profause/profause-web#readme',
      'https://example.com/projects/review-desk/?tab=review',
      'http://localhost:4321',
      'HTTPS://EXAMPLE.COM/UPPER',
    ]) {
      expect(
        projectFrontmatterSchema.safeParse({ ...validProject, repoUrl: value, liveUrl: value })
          .success,
        `expected ${value} to be accepted`,
      ).toBe(true);
    }

    // Every rejection is a string an anchor would happily render: a scheme that runs
    // script, a scheme the browser does not know, a protocol-relative path (which takes
    // the site's scheme and a foreign host), a site-relative path (wrong field: this one
    // is an outbound link), a missing scheme, and the empty string.
    for (const value of [
      'javascript:alert(1)',
      'data:text/html,hello',
      'vbscript:msgbox(1)',
      'ftp://example.com',
      'mailto:profause@example.com',
      'git://github.com/profause/profause-web.git',
      '//example.com/profause-web',
      '/projects/profause-web',
      'github.com/profause/profause-web',
      '',
      '   ',
    ]) {
      for (const field of ['repoUrl', 'liveUrl'] as const) {
        const result = projectFrontmatterSchema.safeParse({ ...validProject, [field]: value });

        expect(result.success, `expected ${field} ${JSON.stringify(value)} to be rejected`).toBe(
          false,
        );
        expect(firstIssuePath(result), `${field} ${JSON.stringify(value)}`).toBe(field);
      }
    }

    // A number is the other shape YAML hands over: `repoUrl: 2026` is a number, not text.
    expect(projectFrontmatterSchema.safeParse({ ...validProject, repoUrl: 2026 }).success).toBe(
      false,
    );
  });

  it('keeps both links on the parsed entry, which is what the detail page reads (P3-03)', () => {
    // The detail page destructures `entry.data.repoUrl` and `liveUrl`; a schema that
    // validated them but dropped them would type-check and render no link. Asserting the
    // output, not just `success`, is what makes that failure visible here.
    const parsed = projectFrontmatterSchema.parse({
      ...validProject,
      repoUrl: 'https://github.com/profause/profause-web',
      liveUrl: 'https://profause.online',
    });

    expect(parsed.repoUrl).toBe('https://github.com/profause/profause-web');
    expect(parsed.liveUrl).toBe('https://profause.online');

    const withoutLinks: ProjectFrontmatter = projectFrontmatterSchema.parse(validProject);
    expect(withoutLinks.repoUrl).toBeUndefined();
    expect(withoutLinks.liveUrl).toBeUndefined();
  });

  it('rejects an endDate earlier than startDate', () => {
    const result = projectFrontmatterSchema.safeParse({ ...validProject, endDate: '2026-02-28' });

    expect(result.success).toBe(false);
    expect(firstIssuePath(result)).toBe('endDate');
  });

  it('accepts an endDate on the same day as startDate', () => {
    expect(
      projectFrontmatterSchema.safeParse({ ...validProject, endDate: '2026-03-01' }).success,
    ).toBe(true);
  });

  it('rejects a project with an empty stack (D6)', () => {
    // A project without a stack is not an entry: the detail page has nothing to show
    // for the field the schema calls required.
    expect(projectFrontmatterSchema.safeParse({ ...validProject, stack: [] }).success).toBe(false);
  });

  it('rejects an unknown frontmatter key instead of dropping it silently (D5)', () => {
    expect(
      projectFrontmatterSchema.safeParse({ ...validProject, repourl: 'https://x.test' }).success,
    ).toBe(false);
  });

  it('produces the documented output type', () => {
    const parsed: ProjectFrontmatter = projectFrontmatterSchema.parse(validProject);

    expect(parsed.stack).toEqual(validProject.stack);
  });
});

/**
 * The tolerated `slug` key (docs/ARCHITECTURE.md §5). It exists because the editor writes
 * it on save; the rule that its value must be absent, empty or the entry's id is enforced
 * in `loader.ts`, because a collection schema never sees the id. Both halves are pinned:
 * here that any string is accepted and then dropped, and there that a mismatched value
 * fails the build naming the file.
 */
describe('tolerated slug key', () => {
  const rows = [
    { name: 'blog', schema: blogFrontmatterSchema, entry: validBlog },
    { name: 'project', schema: projectFrontmatterSchema, entry: validProject },
  ] as const;

  it('has no slug in either parsed type, so a component cannot read one', () => {
    // The runtime half is `'slug' in parsed` above; this is the compile-time half, and it
    // is what `astro check` enforces — a `.parse()` result cannot prove that the column a
    // component would reach for does not exist in the type it compiles against.
    const blogHasSlug: 'slug' extends keyof BlogFrontmatter ? true : false = false;
    const projectHasSlug: 'slug' extends keyof ProjectFrontmatter ? true : false = false;

    expect([blogHasSlug, projectHasSlug]).toEqual([false, false]);
  });

  for (const row of rows) {
    it(`drops the ${row.name} slug the editor writes, so no consumer sees a second source of truth`, () => {
      const parsed = row.schema.parse({ ...row.entry, slug: '' });

      expect('slug' in parsed).toBe(false);
    });

    it(`drops a ${row.name} slug that repeats the id and one that does not, leaving the comparison to the loader`, () => {
      // The schema cannot tell these apart — that is the reason the rule lives in the
      // loader. What it must not do is keep either: a value that survived parsing would
      // be a slug a component could read by mistake.
      expect('slug' in row.schema.parse({ ...row.entry, slug: 'this-entries-id' })).toBe(false);
      expect('slug' in row.schema.parse({ ...row.entry, slug: 'some-other-entry' })).toBe(false);
    });

    it(`rejects a non-string ${row.name} slug, which is not a tolerated spelling`, () => {
      const result = row.schema.safeParse({ ...row.entry, slug: 42 });

      expect(result.success).toBe(false);
      expect(firstIssuePath(result)).toBe('slug');
    });
  }
});

/**
 * The biconditional the whole fix rests on: `YAML_TIMESTAMP` matches exactly the
 * spellings the installed parser turns into a `Date`, and no others.
 *
 * A table of known spellings was the defect, not the fix. Four rounds of patching
 * one shape at a time each left another open (lowercase `t`, a tab, a one-digit
 * month, a bare `+2` zone) because a list of examples only fails when someone edits
 * the list. Here the oracle is the parser itself, so the suite fails when the
 * parser's dialect changes instead of when a row is forgotten.
 *
 * Each row is written **unquoted** into real frontmatter: a quoted row is a string
 * to the parser and would invert the biconditional against the row's intent.
 */
describe('YAML timestamp dialect', () => {
  const CORPUS = [
    // The shapes the reviewer found open, and the fifth the audit missed first:
    // `{1,2}` month/day is valid to the parser, so `2026-2-30` is 2 March to it.
    '2026-02-30',
    '2026-2-30',
    '2026-2-29',
    '2026-2-28',
    '2028-2-29',
    '2026-02-30t10:00:00Z',
    '2026-02-30\t10:00:00Z',
    '2026-02-30   10:00:00Z',
    // Separators the parser accepts beyond `T` and one space.
    '2026-11-18T10:30:00Z',
    '2026-11-18t10:30:00Z',
    '2026-11-18 10:30:00Z',
    '2026-11-18\t10:30:00Z',
    '2026-11-18   10:30:00Z',
    // Zone forms: `±H`, `±HH`, `±HH:MM`, and the two that are *not* timestamps.
    '2026-11-18T10:30:00+2',
    '2026-11-18T10:30:00+02',
    '2026-11-18T10:30:00-5',
    '2026-11-18T10:30:00-05:00',
    '2026-11-18T10:30:00+05:30',
    '2026-11-18T10:30:00+0200',
    '2026-11-18T10:30:00z',
    // Fractional seconds, which the parser truncates to milliseconds.
    '2026-11-18T10:30:00.5Z',
    '2026-11-18T10:30:00.123456Z',
    // One-digit hour and minute.
    '2026-11-18T1:30:00Z',
    '2026-11-18T10:3:00Z',
    // The parser rolls a month or day out of range instead of refusing it.
    '2026-13-45',
    // Zone-less: a `Date` to the parser, rejected by this project's policy (D4).
    '2026-11-18T10:30:00',
    '2026-11-18 10:30:00',
    // Valid controls, including the leap day that exists.
    '2026-11-18',
    '2028-02-29',
    '2026-02-3',
    // Not timestamps at all.
    '2026-11',
    '2026-002-30',
    '2026',
    'March 5, 2026',
  ];

  function parserValue(row: string): unknown {
    const { frontmatter } = parseFrontmatter(`---\npublishedAt: ${row}\n---\n\nBody.\n`);

    return frontmatter.publishedAt;
  }

  it('reads the parser Astro itself installs, not a second copy', () => {
    // The cross-check is only worth something if it reads the parser the build
    // reads. A nested install would leave this test comparing the wrong file.
    const require = createRequire(import.meta.url);
    const installRoot = (id: string) => {
      const resolved = require.resolve(id);
      const marker = 'node_modules/';

      return resolved.slice(0, resolved.lastIndexOf(marker) + marker.length);
    };

    expect(installRoot('@astrojs/internal-helpers/frontmatter')).toBe(
      installRoot('astro/package.json'),
    );
    // `frontmatter.ts` walks the tree with `yaml` directly, so that copy has to be the
    // one Astro's helper uses, not a second install.
    expect(installRoot('yaml')).toBe(installRoot('@astrojs/internal-helpers/frontmatter'));

    const yamlPackage = JSON.parse(
      readFileSync(join(dirname(dirname(require.resolve('yaml'))), 'package.json'), 'utf8'),
    ) as { version: string };
    const helpersPackage = JSON.parse(
      readFileSync(
        join(
          dirname(dirname(require.resolve('@astrojs/internal-helpers/frontmatter'))),
          'package.json',
        ),
        'utf8',
      ),
    ) as { dependencies: Record<string, string> };

    expect(helpersPackage.dependencies.yaml).toContain(
      yamlPackage.version.split('.').slice(0, 2).join('.'),
    );

    const astroPackage = require('astro/package.json') as { dependencies: Record<string, string> };
    const helperRoot = dirname(dirname(require.resolve('@astrojs/internal-helpers/frontmatter')));
    const helperPackage = JSON.parse(readFileSync(join(helperRoot, 'package.json'), 'utf8')) as {
      version: string;
    };

    // Astro declares the range; if it moves to a new minor, the production this
    // file copies may have changed too, and the suite should say so rather than pass.
    expect(astroPackage.dependencies['@astrojs/internal-helpers']).toContain(
      helperPackage.version.split('.').slice(0, 2).join('.'),
    );
  });

  it('turns into a Date exactly the spellings the regex matches', () => {
    const disagreements = CORPUS.flatMap((row) => {
      const parserGivesDate = parserValue(row) instanceof Date;
      const regexMatches = YAML_TIMESTAMP.test(row);
      if (parserGivesDate === regexMatches) return [];

      return [
        `${JSON.stringify(row)}: parser ${parserGivesDate ? 'yields a Date' : `yields ${typeof parserValue(row)}`}, regex ${regexMatches ? 'matches' : 'does not match'}`,
      ];
    });

    expect(disagreements).toEqual([]);
  });

  it('resolves every accepted spelling to the instant the parser resolves it to', () => {
    // Shape agreement is not enough: an author who writes a zone and a reader who
    // reads one have to mean the same moment, whatever spelling was used.
    const mismatches = CORPUS.flatMap((row) => {
      const parsed = parserValue(row);
      if (!(parsed instanceof Date)) return [];

      const ours = parseIsoDate(row);
      // Policy rejections (impossible day, missing zone) are the schema's job, not the
      // dialect's; this test pins arithmetic, so they are not mismatches.
      if (ours === undefined) return [];
      if (ours.getTime() === parsed.getTime()) return [];

      return [
        `${JSON.stringify(row)}: this module ${ours.toISOString()}, parser ${parsed.toISOString()}`,
      ];
    });

    expect(mismatches).toEqual([]);
  });

  it('exercises both sides of the biconditional', () => {
    // A corpus that happened to be all-Dates (or all-strings) would pass the two tests
    // above while comparing nothing, which is the failure mode this whole fix is about.
    const dates = CORPUS.filter((row) => parserValue(row) instanceof Date);

    expect(dates.length).toBeGreaterThanOrEqual(20);
    expect(CORPUS.length - dates.length).toBeGreaterThanOrEqual(5);
  });
});
