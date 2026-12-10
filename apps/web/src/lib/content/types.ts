/**
 * Structural types for content entries, so `src/lib/content/**` can be unit-tested
 * without the Astro runtime.
 *
 * `CollectionEntry<'blog'>` comes from the virtual `astro:content` module, which no
 * Vitest process can import — importing it here would make every helper testable
 * only through a full build, the position `schemas.ts` was extracted to escape.
 * These interfaces describe the shape the helpers actually read, and Astro's entry
 * type satisfies them: pages pass `CollectionEntry<'blog'>` straight in, and a test
 * passes a literal.
 *
 * Fields match the schemas in `./schemas.ts` exactly; optional ones are declared
 * `| undefined` to match the parsed output under `exactOptionalPropertyTypes`
 * (docs/ARCHITECTURE.md §5 explains the same rule for the shared contracts).
 */

export interface BlogData {
  title: string;
  description: string;
  publishedAt: Date;
  updatedAt?: Date | undefined;
  author: string;
  tags: string[];
  category: string;
  draft: boolean;
  coverImage?: string | undefined;
}

export interface ProjectData {
  title: string;
  summary: string;
  stack: string[];
  repoUrl?: string | undefined;
  liveUrl?: string | undefined;
  startDate: Date;
  endDate?: Date | undefined;
  featured: boolean;
  draft: boolean;
}

/** What the helpers need from a blog entry. `id` is the URL slug (file path minus extension). */
export interface BlogEntryLike {
  id: string;
  data: BlogData;
  /** Raw MDX body, used for reading time. Absent for data-only entries. */
  body?: string | undefined;
}

export interface ProjectEntryLike {
  id: string;
  data: ProjectData;
  body?: string | undefined;
}
