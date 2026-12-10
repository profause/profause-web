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
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_DATE_TIME = /^\d{4}-\d{2}-\d{2}[T ].*$/;

export const contentDateSchema = z.preprocess((value) => {
  if (value instanceof Date) return value;
  if (typeof value !== 'string') return value;

  const text = value.trim();

  if (ISO_DATE.test(text)) {
    // Round-trip through the calendar instead of trusting the parser:
    // `new Date('2026-02-30')` becomes 2 March in V8, which would turn a typo into
    // a plausible wrong date. A date that does not exist is an author error.
    const parsed = new Date(`${text}T00:00:00.000Z`);
    if (Number.isNaN(parsed.getTime())) return value; // `2026-13-45`
    return parsed.toISOString().slice(0, 10) === text ? parsed : value;
  }

  if (ISO_DATE_TIME.test(text)) {
    const parsed = new Date(text.replace(' ', 'T'));
    return Number.isNaN(parsed.getTime()) ? value : parsed;
  }

  return value;
}, z.date({ error: 'expected a date such as 2026-11-18' }));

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
export const blogFrontmatterSchema = z
  .object({
    title: z.string().trim().min(1),
    description: z.string().trim().min(1).max(200),
    publishedAt: contentDateSchema,
    updatedAt: contentDateSchema.optional(),
    author: z.string().trim().min(1),
    tags: z.array(taxonomyTermSchema),
    category: taxonomyTermSchema,
    draft: z.boolean().default(true),
    coverImage: coverImageSchema.optional(),
  })
  .refine(
    (value) => value.updatedAt === undefined || value.updatedAt >= value.publishedAt,
    {
      // A revision date before the publication date is a copy-paste error, not an
      // editorial statement, and it renders as a negative "updated 3 months before
      // it was published" line in the article header.
      message: 'updatedAt must not precede publishedAt',
      path: ['updatedAt'],
    },
  );

/**
 * Project frontmatter — docs/ARCHITECTURE.md §5:
 *
 * ```yaml
 * title, summary, stack[], repoUrl?, liveUrl?, startDate, endDate?, featured, draft
 * ```
 *
 * `featured` defaults to false (a project is not promoted by omission); `draft`
 * defaults to true, as for blog entries.
 */
export const projectFrontmatterSchema = z
  .object({
    title: z.string().trim().min(1),
    summary: z.string().trim().min(1),
    stack: z.array(taxonomyTermSchema),
    repoUrl: httpUrlSchema.optional(),
    liveUrl: httpUrlSchema.optional(),
    startDate: contentDateSchema,
    endDate: contentDateSchema.optional(),
    featured: z.boolean().default(false),
    draft: z.boolean().default(true),
  })
  .refine((value) => value.endDate === undefined || value.endDate >= value.startDate, {
    message: 'endDate must not precede startDate',
    path: ['endDate'],
  });

export type BlogFrontmatter = z.infer<typeof blogFrontmatterSchema>;
export type ProjectFrontmatter = z.infer<typeof projectFrontmatterSchema>;
