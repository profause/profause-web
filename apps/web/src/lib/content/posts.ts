import { compareText } from './order';
import type { BlogEntryLike, ProjectEntryLike } from './types';

/**
 * Ordering and publication rules for the two collections. Every page that lists
 * entries goes through these functions, so "what appears on the site" is decided in
 * one place and can be tested without rendering anything.
 */

/**
 * Newest first, `id` breaking a tie so two runs of the build agree. Exported because
 * every listing orders this way and a second copy of the rule would drift.
 */
export function compareByPublishedAtDesc(a: BlogEntryLike, b: BlogEntryLike): number {
  const delta = b.data.publishedAt.valueOf() - a.data.publishedAt.valueOf();

  return delta === 0 ? compareText(a.id, b.id) : delta;
}

/** Published articles, newest first. Drafts are removed here, not in the page. */
export function publishedPosts<T extends BlogEntryLike>(entries: readonly T[]): T[] {
  return entries.filter((entry) => !entry.data.draft).sort(compareByPublishedAtDesc);
}

/** Every article, newest first, drafts included — for a view that must show unpublished work. */
export function allPosts<T extends BlogEntryLike>(entries: readonly T[]): T[] {
  return [...entries].sort(compareByPublishedAtDesc);
}

/**
 * Published projects: featured first, then by end date (ongoing projects, which
 * have no end date, sort above finished ones of the same vintage), then `id`.
 */
export function publishedProjects<T extends ProjectEntryLike>(entries: readonly T[]): T[] {
  return entries
    .filter((entry) => !entry.data.draft)
    .sort((a, b) => {
      if (a.data.featured !== b.data.featured) return a.data.featured ? -1 : 1;

      // Ongoing before finished: a project with no `endDate` is active work, and
      // comparing it by start date would file a project begun in 2024 below one
      // that ended in 2025.
      const aOngoing = a.data.endDate === undefined;
      const bOngoing = b.data.endDate === undefined;
      if (aOngoing !== bOngoing) return aOngoing ? -1 : 1;

      const aKey = (a.data.endDate ?? a.data.startDate).valueOf();
      const bKey = (b.data.endDate ?? b.data.startDate).valueOf();

      return aKey === bKey ? compareText(a.id, b.id) : bKey - aKey;
    });
}

/** Featured projects only, for the home page. */
export function featuredProjects<T extends ProjectEntryLike>(entries: readonly T[]): T[] {
  return publishedProjects(entries).filter((entry) => entry.data.featured);
}

export interface RelatedOptions {
  /** Maximum number of entries to return. Default 3. Must be a positive integer. */
  limit?: number;
}

/**
 * Related articles: shared tags count for more than a shared category, because a
 * tag says what an article is about while a category only says where it is filed.
 *
 * Scoring is 3 per shared tag plus 1 for the same category, so one shared tag beats
 * a category match — filing two unrelated posts under "backend" should not make
 * them related. Only entries that score above zero are returned: an empty list is
 * an honest answer, and the page hides the section. `publishedAt` then `id` break
 * ties, so the ordering does not depend on the order `getCollection` returned.
 */
export function relatedPosts<T extends BlogEntryLike>(
  entry: T,
  entries: readonly T[],
  options: RelatedOptions = {},
): T[] {
  const { limit = 3 } = options;
  // Rejected rather than quietly emptied: a `limit` of `0` or `NaN` would render an
  // empty "related" section that looks like an article with nothing in common.
  if (!Number.isInteger(limit) || limit < 1) {
    throw new Error(`limit must be a positive integer, received ${limit}`);
  }

  const tags = new Set(entry.data.tags);

  return (
    entries
      .filter((candidate) => candidate.id !== entry.id && !candidate.data.draft)
      .map((candidate) => {
        const sharedTags = candidate.data.tags.filter((tag) => tags.has(tag)).length;
        const score = sharedTags * 3 + (candidate.data.category === entry.data.category ? 1 : 0);

        return { candidate, score };
      })
      .filter(({ score }) => score > 0)
      // `compareByPublishedAtDesc` already breaks its own tie by `id`, so a second
      // comparison here could never run.
      .sort((a, b) =>
        a.score === b.score
          ? compareByPublishedAtDesc(a.candidate, b.candidate)
          : b.score - a.score,
      )
      .slice(0, limit)
      .map(({ candidate }) => candidate)
  );
}

/** Previous/next article by publication order, for the article footer. */
export function adjacentPosts<T extends BlogEntryLike>(
  entry: T,
  entries: readonly T[],
): { previous: T | undefined; next: T | undefined } {
  const ordered = publishedPosts(entries);
  const index = ordered.findIndex((candidate) => candidate.id === entry.id);

  if (index === -1) return { previous: undefined, next: undefined };

  return {
    // `previous` is older, `next` is newer: the order a reader moves through them.
    previous: ordered[index + 1],
    next: ordered[index - 1],
  };
}
