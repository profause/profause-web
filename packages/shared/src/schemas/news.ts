import { z } from 'zod';
import type { NewsCategory, NewsStatus } from '../types/news.js';

/** ISO 8601 date-time; feed and Firestore strings may carry a UTC offset. */
export const isoDateTimeSchema = z.iso.datetime({ offset: true });

/**
 * http(s) only (docs/ARCHITECTURE.md §5): these URLs become rendered links, and
 * a bare `z.url()` also accepts `javascript:`, `data:`, `file:` and `ftp:`.
 */
export const httpUrlSchema = z.url({ protocol: /^https?$/i });

/**
 * A cover image reference: an absolute `http(s)` URL (a Storage download URL) or a
 * site-relative path. The same narrowing as the blog cover (docs/ARCHITECTURE.md §5),
 * and for the same reason: `//host/path` is a protocol-relative URL, not a path on this
 * site, so it is rejected rather than resolved against whatever host renders it.
 */
export const coverImageSchema = z
  .string()
  .trim()
  .min(1)
  .refine(
    (value) =>
      value.startsWith('/') ? !value.startsWith('//') : httpUrlSchema.safeParse(value).success,
    'expected a site-relative path (/…) or an http(s) URL',
  );

export const newsStatuses = [
  'pending_review',
  'approved',
  'rejected',
  'published',
] as const satisfies readonly NewsStatus[];

export const newsStatusSchema = z.enum(newsStatuses);

export const newsCategories = [
  'backend',
  'frontend',
  'devops',
  'ai-ml',
  'security',
  'databases',
  'architecture',
  'mobile',
  'tools',
  'other',
] as const satisfies readonly NewsCategory[];

export const newsCategorySchema = z.enum(newsCategories);

/** The plain shape, without cross-field rules — safe to `.partial()` / `.extend()`. */
export const newsItemBaseSchema = z.object({
  id: z.string().min(1),
  title: z.string().trim().min(1),
  description: z.string().trim().min(1).max(500),
  originalUrl: httpUrlSchema,
  canonicalUrl: httpUrlSchema,
  /** sha256(canonicalUrl) as lowercase hex. */
  fingerprint: z.string().regex(/^[0-9a-f]{64}$/, 'expected a lowercase hex sha256'),
  sourceId: z.string().min(1),
  sourceName: z.string().min(1),
  category: newsCategorySchema,
  tags: z.array(z.string().trim().min(1)),
  publishedAt: isoDateTimeSchema,
  collectedAt: isoDateTimeSchema,
  status: newsStatusSchema,
  /** Required by the refinement below once status === "published". */
  slug: z.string().min(1).optional(),
  summary: z.string().trim().min(1).max(500).optional(),
  /** Editor-set cover image; the editorial action sets it, ingestion never does. */
  coverImage: coverImageSchema.optional(),
  reviewedAt: isoDateTimeSchema.optional(),
  reviewedBy: z.string().min(1).optional(),
  updatedAt: isoDateTimeSchema.optional(),
});

/** Invariant 3 (docs/ARCHITECTURE.md §5): a published item must have a slug. */
export function publishedRequiresSlug(item: {
  status: NewsStatus;
  slug?: string | undefined;
}): boolean {
  return item.status !== 'published' || (item.slug !== undefined && item.slug.length > 0);
}

export const newsItemSchema = newsItemBaseSchema.refine(publishedRequiresSlug, {
  path: ['slug'],
  message: 'slug is required when status is "published"',
});

export type NewsItemInput = z.input<typeof newsItemBaseSchema>;
export type NewsItemParsed = z.output<typeof newsItemBaseSchema>;
