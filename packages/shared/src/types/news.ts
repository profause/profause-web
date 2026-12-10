/**
 * News contracts — docs/ARCHITECTURE.md §5. TypeScript is the source of truth;
 * the matching zod schemas live in src/schemas/news.ts.
 */

export type NewsStatus = 'pending_review' | 'approved' | 'rejected' | 'published';

export type NewsCategory =
  | 'backend'
  | 'frontend'
  | 'devops'
  | 'ai-ml'
  | 'security'
  | 'databases'
  | 'architecture'
  | 'mobile'
  | 'tools'
  | 'other';

export interface NewsItem {
  id: string;
  title: string;
  /** Feed summary, plain text, max 500 chars. */
  description: string;
  /** Exactly as it appeared in the feed. */
  originalUrl: string;
  /** Normalized URL, the unique key for dedupe. */
  canonicalUrl: string;
  /** sha256(canonicalUrl) — dedupe key and stable id. */
  fingerprint: string;
  sourceId: string;
  /** Denormalized for display. */
  sourceName: string;
  category: NewsCategory;
  tags: string[];
  /** ISO 8601, from the feed. */
  publishedAt: string;
  /** ISO 8601. */
  collectedAt: string;
  status: NewsStatus;
  /** Required once status === "published". */
  slug?: string | undefined;
  /** Editor-written, overrides description in the UI. */
  summary?: string | undefined;
  /** Editor-set cover image: a site-relative path or an http(s) URL (docs/ARCHITECTURE.md §5). */
  coverImage?: string | undefined;
  reviewedAt?: string | undefined;
  /** Admin uid. */
  reviewedBy?: string | undefined;
  updatedAt?: string | undefined;
}
