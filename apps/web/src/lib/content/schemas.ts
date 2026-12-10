import { z } from 'zod';

/**
 * Frontmatter contracts for the two git-backed content collections
 * (docs/ARCHITECTURE.md §5, "Article frontmatter (blog) and project frontmatter").
 *
 * The schemas live here rather than inline in `src/content.config.ts` for one
 * reason that matters operationally: `content.config.ts` imports the virtual
 * `astro:content` module, which no Vitest process can resolve, so a schema
 * written there can only ever be tested by a whole `astro build`. Every rule
 * below therefore ships with a test that feeds it invalid input
 * (`schemas.test.ts`), and `content.config.ts` stays a thin wiring file that
 * imports these schemas so the tested definition is the one the build enforces.
 *
 * `zod` is imported directly, not from `astro/zod`: the workspace resolves a
 * single zod 4.6.7 copy (`npm ls zod`), and `astro/zod` is a re-export of that
 * same package, so both paths are the same instance and this module stays
 * importable without Astro.
 */

/**
 * A frontmatter date. YAML parses an unquoted `2026-01-14` into a `Date` while a
 * quoted `"2026-01-14"` stays a string, so both are accepted; anything else is
 * rejected with a message an author can act on.
 *
 * Not `z.coerce.date()`: coercion turns `publishedAt: the eighteenth of November`
 * into `new Date('the eighteenth of November')` — an Invalid Date, still an
 * `object` — so the build failed with `expected type "date", received "object"`
 * and no hint about the value. It also accepts `publishedAt: 2026`, silently
 * meaning "1970 plus two seconds". Matching an ISO-shaped string first keeps the
 * error text pointing at the frontmatter line that is wrong.
 */
/**
 * Days per month, derived rather than hardcoded: month+1 with day 0 is the last
 * day of month, so February is 28 or 29 without a leap-year rule to get wrong.
 */
function calendarDayExists(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1) return false;

  return day <= new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * The YAML timestamp production, copied verbatim from the parser Astro uses.
 *
 * Source: `yaml@2.9.1`, `node_modules/yaml/dist/schema/yaml-1.1/timestamp.js`
 * (`timestamp.test`, lines 78–83). Astro reaches it through
 * `node_modules/@astrojs/internal-helpers/dist/yaml.js`, which calls
 * `parseDocument(source, { customTags: ['timestamp'], merge: true, schema: 'core' })`.
 *
 * This is a copy rather than a reading: everything the parser turns into a `Date`
 * matches, and nothing else does. `schemas.test.ts` pins that biconditional against
 * the real parser over a corpus of spellings, so a parser upgrade that changes the
 * dialect fails the suite instead of quietly widening a hole in it.
 *
 * Do not narrow or widen this by hand. Successive rounds of hand-patching spellings
 * (`[T ]` for `T`-or-space) each left a shape open — a lowercase `t`, a tab, a
 * one-digit month, a `+2` offset — because a list of known spellings only fails
 * when someone edits the list. Re-copy the production and let the test decide.
 *
 * Groups: 1 year, 2 month, 3 day, 4 hour, 5 minute, 6 second (with its fraction),
 * 7 fraction, 8 zone. Month and day are `{1,2}`, which is why `2026-2-30` is a
 * `Date` to the parser and must be an impossible day here, not an unparsed string.
 */
export const YAML_TIMESTAMP =
  /^([0-9]{4})-([0-9]{1,2})-([0-9]{1,2})(?:(?:t|T|[ \t]+)([0-9]{1,2}):([0-9]{1,2}):([0-9]{1,2}(\.[0-9]+)?)(?:[ \t]*(Z|[-+][012]?[0-9](?::[0-9]{2})?))?)?$/;

interface IsoTimeParts {
  hour: number;
  minute: number;
  /** Whole seconds; the parser passes the written value through `ToIntegerOrInfinity`. */
  second: number;
  millisecond: number;
  /** The zone as written, `undefined` when the timestamp carries none (D4). */
  zone: string | undefined;
}

interface IsoDateParts {
  year: number;
  month: number;
  day: number;
  /** `undefined` for a date-only value. */
  time: IsoTimeParts | undefined;
}

function splitIsoDate(text: string): IsoDateParts | undefined {
  const match = YAML_TIMESTAMP.exec(text.trim());
  if (match === null) return undefined;

  const [, year = '', month = '', day = '', hour, minute, second, fraction, zone] = match;

  return {
    year: Number(year),
    month: Number(month),
    day: Number(day),
    time:
      hour === undefined
        ? undefined
        : {
            hour: Number(hour),
            minute: Number(minute),
            second: Number.parseInt(second ?? '0', 10),
            // Milliseconds, truncated as the parser truncates them: `.5` is 500 and
            // `.123456` is 123, so a quoted spelling and an unquoted one agree.
            millisecond: fraction === undefined ? 0 : Number(`${fraction}00`.slice(1, 4)),
            zone,
          },
  };
}

/**
 * The zone as minutes east of UTC, mirroring the parser's `parseSexagesimal` plus
 * its `if (Math.abs(d) < 30) d *= 60`: `+02:00` and `+02` are 120 minutes, `+2` is
 * two *hours* (120) because a bare number that small cannot be hours-of-offset
 * otherwise, and `-05:30` is -330.
 */
function zoneOffsetMinutes(zone: string): number {
  const sign = zone.startsWith('-') ? -1 : 1;
  const magnitude = zone
    .slice(1)
    .split(':')
    .reduce((total, part) => total * 60 + Number(part), 0);

  return sign * (magnitude < 30 ? magnitude * 60 : magnitude);
}

/**
 * True when the text matches the YAML timestamp production — whether or not the day
 * exists. Frontmatter auditing needs that distinction (`frontmatter.ts`): an
 * impossible unquoted date never reaches this schema as text, because the YAML
 * parser has already rolled it forward into a `Date`.
 */
export function isIsoShapedDate(text: string): boolean {
  return splitIsoDate(text.trim()) !== undefined;
}

/**
 * Parse a date the author wrote, or `undefined` if it is not a real calendar day.
 * The day is validated **as written**, before parsing: `new Date('2026-02-30')`
 * becomes 2 March in V8, which would turn a typo into a plausible wrong date.
 * Validating the written day rather than round-tripping the parsed value also
 * keeps an offset timestamp working, because 00:30 at +02:00 is the previous day
 * in UTC and is still a real date.
 */
export function isRealCalendarDay(text: string): boolean {
  const parts = splitIsoDate(text);

  return parts !== undefined && calendarDayExists(parts.year, parts.month, parts.day);
}

/**
 * True for a timestamp that carries a time but no zone designator. Exported for the
 * same reason as `isRealCalendarDay`: an unquoted one reaches the schema as a `Date`
 * the parser has already resolved — its `resolve` calls `Date.UTC`, so the written
 * time is read as UTC without saying so — and the schema can no longer see that the
 * zone was missing (D4).
 */
export function isZoneLessDateTime(text: string): boolean {
  const parts = splitIsoDate(text);

  return parts !== undefined && parts.time !== undefined && parts.time.zone === undefined;
}

export function parseIsoDate(text: string): Date | undefined {
  const parts = splitIsoDate(text);
  if (parts === undefined || !calendarDayExists(parts.year, parts.month, parts.day))
    return undefined;

  // D4: `2026-11-18T10:00:00` names no zone, so the file does not say which instant
  // it means — and the parser silently supplies UTC for the unquoted form (its
  // `resolve` calls `Date.UTC`), which is not what an author writing "10:00" usually
  // means. Reject it and ask for a zone, or a date-only value. Measured, not assumed:
  // the unquoted form resolves to 10:30Z under TZ=UTC, Asia/Tokyo and America/New_York
  // alike, so this rule is about the missing intent rather than a machine-dependent
  // build. A timestamp that does carry a zone, in any form the parser accepts (`Z`,
  // `+02:00`, `+2`, `-5`), is unambiguous and therefore fine.
  const time = parts.time;
  if (time !== undefined && time.zone === undefined) return undefined;

  // The same arithmetic the parser's `resolve` does, so a quoted spelling and an
  // unquoted one produce the same instant. Note that `Date.UTC` maps a year of
  // 0000–0099 to 1900–1999, and the parser's `resolve` inherits exactly that; the
  // mapping is left in place because matching the parser matters more than the
  // fourth digit, and a 3-digit year cannot reach here (the production needs four).
  const written = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    time?.hour ?? 0,
    time?.minute ?? 0,
    time?.second ?? 0,
    time?.millisecond ?? 0,
  );

  const zone = time?.zone;
  const instant =
    zone === undefined || zone === 'Z' ? written : written - zoneOffsetMinutes(zone) * 60_000;

  return new Date(instant);
}

const DATE_MESSAGE =
  'expected a date such as 2026-11-18, or a timestamp with a timezone such as 2026-11-18T10:30:00Z';

export const contentDateSchema = z.preprocess(
  (value) => {
    if (value instanceof Date) return value;
    if (typeof value !== 'string') return value;

    // Both spellings YAML can hand over, `2026-11-18` and `2026-11-18T10:30:00Z`,
    // take this path. An impossible unquoted date does not: the YAML parser has
    // already converted it to a `Date` and lost the written day, which is why
    // `frontmatter.ts` audits the source text as well.
    return parseIsoDate(value) ?? value;
  },
  z.date({ error: DATE_MESSAGE }),
);

/**
 * http(s) only, for the same reason the shared contracts restrict their URL
 * fields (docs/ARCHITECTURE.md §5): these values become rendered `href`s, and a
 * bare `z.url()` also accepts `javascript:`, `data:` and `ftp:`.
 */
export const httpUrlSchema = z.url({ protocol: /^https?$/i });

/**
 * A path served by this site. Content is domain-independent (owner decision,
 * 2026-12-10: the apex is `https://profause.online`, so no entry hardcodes a
 * host): a cover image is either site-relative or an absolute http(s) URL.
 */
export const siteRelativePathSchema = z
  .string()
  .regex(/^\/(?!\/)/, 'expected a site-relative path such as /images/blog/entry.webp');

export const coverImageSchema = z.union([siteRelativePathSchema, httpUrlSchema]);

/** A taxonomy term as authored. Empty or whitespace-only terms are rejected. */
export const taxonomyTermSchema = z.string().trim().min(1);

/**
 * The tolerated `slug` key (docs/ARCHITECTURE.md §5).
 *
 * It exists for one reason, and it is measured rather than assumed: Keystatic's editor
 * writes the key on every save (`slug: ''` on a draft entry, checked in a browser), and
 * while both schemas were plain `strictObject`s, every entry the editor wrote was
 * unbuildable. Dropping the editor was the alternative; tolerating a key the build then
 * checks was the smaller one.
 *
 * The key is not inert, which is why it is checked rather than ignored: Astro's `glob`
 * loader derives an entry's id from a **truthy** frontmatter `slug` before it falls back
 * to the file path (`node_modules/astro/dist/content/loaders/glob.js:20`, measured — a
 * `slug: 42` entry is reported as `blog → 42 … does not match collection schema`). So an
 * empty value is the editor's harmless artifact, `slug: <id>` restates the id, and any
 * other value would silently become the URL — the second source of truth §5 forbids.
 *
 * The key is parsed and then **removed** from the parsed entry, because the entry id —
 * the file path without its extension — is the only slug this site has. `withoutSlug`
 * below does the removal rather than a field-level `.transform(() => undefined)`, which
 * would leave the key on the object with an `undefined` value; here `'slug' in data` is
 * false for every spelling, so no consumer can read a second source of truth even by
 * accident.
 *
 * The schema cannot compare the value with the id — a collection schema never sees the
 * id — so it accepts any string, and `auditedMarkdownLoader` fails the build when an
 * entry's stored id is not its file name, naming the file (`slugMismatchProblems` in
 * `loader.ts`, which reads that from the store after the load rather than from the text).
 * A non-string value fails here instead: `slug: 42` is a schema error, not a tolerated
 * spelling.
 */
const toleratedSlugSchema = z.string().optional();

/**
 * Drops the tolerated `slug` key from a parsed entry. Written as a spread and `delete`
 * rather than a destructuring rest because it is the same expression every reader of
 * the parsed object then sees: the key is gone, not present-and-undefined.
 */
function withoutSlug<T extends { slug?: string | undefined }>(value: T): Omit<T, 'slug'> {
  const rest = { ...value };
  delete rest.slug;
  return rest;
}

/**
 * Blog frontmatter — docs/ARCHITECTURE.md §5:
 *
 * ```yaml
 * title: string          # required
 * description: string    # required, <= 200 chars
 * publishedAt: date      # required
 * updatedAt: date        # optional
 * author: string         # required
 * tags: string[]         # required
 * category: string       # required
 * draft: boolean         # default true
 * coverImage: string     # optional
 * ```
 *
 * `category` and the `tags` entries stay free strings because §5 types them as
 * strings: this schema validates shape and length, never a closed list. Taxonomy
 * pages are derived from the terms the entries actually use
 * (`src/lib/content/taxonomy.ts`), so authoring a new category needs no schema
 * change and a typo cannot silently fall back to an "other" bucket.
 *
 * `draft` defaults to **true**: an entry that forgets the field is not published.
 * The default is the safe direction — the failure mode of the opposite default is
 * shipping an unfinished post.
 */
/**
 * The blog frontmatter **shape**, before the date refinement and the `slug` removal.
 *
 * Exported for one consumer: `src/keystatic.config.test.ts`, which fails when the editor's
 * form and this shape disagree, because a field the form lacks is dropped from the
 * frontmatter on a save (silent data loss) and a field the shape lacks fails the build on
 * the next save. A refined or transformed schema has no `.shape`, so the object is named
 * here rather than reached through the exported schema.
 */
export const blogFrontmatterObject = z.strictObject({
  // The tolerated editor key: parsed, checked against the entry id by the loader, and
  // removed before any consumer sees it (`toleratedSlugSchema` above).
  slug: toleratedSlugSchema,
  title: z.string().trim().min(1),
  description: z.string().trim().min(1).max(200),
  publishedAt: contentDateSchema,
  updatedAt: contentDateSchema.optional(),
  author: z.string().trim().min(1),
  tags: z.array(taxonomyTermSchema),
  category: taxonomyTermSchema,
  draft: z.boolean().default(true),
  coverImage: coverImageSchema.optional(),
});

export const blogFrontmatterSchema = blogFrontmatterObject
  .refine((value) => value.updatedAt === undefined || value.updatedAt >= value.publishedAt, {
    // A revision date before the publication date is a copy-paste error, not an
    // editorial statement, and it renders as a negative "updated 3 months before
    // it was published" line in the article header.
    message: 'updatedAt must not precede publishedAt',
    path: ['updatedAt'],
  })
  .transform(withoutSlug);

/**
 * Project frontmatter — docs/ARCHITECTURE.md §5:
 *
 * ```yaml
 * title, summary, stack[], repoUrl?, liveUrl?, startDate, endDate?, featured, draft
 * ```
 *
 * `featured` defaults to false (a project is not promoted by omission); `draft`
 * defaults to true, as for blog entries. The object is named separately from the exported
 * schema for the same reason as `blogFrontmatterObject`: the editor-form parity test needs
 * a `.shape`.
 */
export const projectFrontmatterObject = z.strictObject({
  // The tolerated editor key, exactly as in the blog schema above.
  slug: toleratedSlugSchema,
  title: z.string().trim().min(1),
  summary: z.string().trim().min(1),
  // D6: a project with no stack is not an entry. `tags` stays allowed empty —
  // an article is not obliged to carry any — and `docs/CONTENT.md` says so.
  stack: z.array(taxonomyTermSchema).min(1),
  repoUrl: httpUrlSchema.optional(),
  liveUrl: httpUrlSchema.optional(),
  startDate: contentDateSchema,
  endDate: contentDateSchema.optional(),
  featured: z.boolean().default(false),
  draft: z.boolean().default(true),
});

export const projectFrontmatterSchema = projectFrontmatterObject
  .refine((value) => value.endDate === undefined || value.endDate >= value.startDate, {
    message: 'endDate must not precede startDate',
    path: ['endDate'],
  })
  .transform(withoutSlug);

export type BlogFrontmatter = z.infer<typeof blogFrontmatterSchema>;
export type ProjectFrontmatter = z.infer<typeof projectFrontmatterSchema>;
