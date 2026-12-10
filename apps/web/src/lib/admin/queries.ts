import type { NewsCategory, NewsStatus } from '@profause-web/shared';

/**
 * The dashboard's read shapes — P4-02.
 *
 * Every list the admin dashboard runs is described here as a plain specification, and
 * two things are derived from the same description:
 *
 *  - `apps/web/src/lib/admin/news-repository.ts` turns it into the actual Firestore
 *    query, so a spec cannot drift from the query that ships;
 *  - `indexes.test.ts` turns it into the composite index the query requires, so a
 *    missing index is a failing test rather than a runtime error in the dashboard.
 *
 * A spec carries no SDK import: this module must stay usable by a build script and by
 * a test that has no emulator.
 */

export type DashboardQuerySpec = NewsListQuerySpec | ReviewHistoryQuerySpec;

interface QueryBase {
  /** Rows are fetched a page at a time; the limit is part of the query, not the UI. */
  readonly limit: number;
}

export interface NewsListQuerySpec extends QueryBase {
  readonly kind: 'news';
  readonly status: NewsStatus;
  readonly sourceId?: string | undefined;
  readonly category?: NewsCategory | undefined;
  /**
   * `collectedAt` is the review queue's order; `publishedAt` is the order the public
   * site needs for published items (ADR-002 snapshot), which shares this collection.
   */
  readonly orderBy: 'collectedAt' | 'publishedAt';
  readonly direction: 'desc';
}

export interface ReviewHistoryQuerySpec extends QueryBase {
  readonly kind: 'reviewEvents';
  readonly newsItemId: string;
  readonly orderBy: 'at';
  readonly direction: 'desc';
}

/** Rows per page in the dashboard list. */
export const NEWS_PAGE_SIZE = 25;

/** Review history is capped by the seed data rather than by a page control. */
export const REVIEW_HISTORY_LIMIT = 100;

export interface NewsListInput {
  status: NewsStatus;
  sourceId?: string | undefined;
  category?: NewsCategory | undefined;
  limit?: number;
}

/**
 * The news list: always filtered by status (the queue the editor is working through),
 * optionally narrowed by source and category, newest collection first.
 */
export function newsListQuery(input: NewsListInput): NewsListQuerySpec {
  return {
    kind: 'news',
    status: input.status,
    // `exactOptionalPropertyTypes`: an empty filter is absent, not an empty string, so
    // the query builder never emits `where('sourceId', '==', '')`.
    sourceId: input.sourceId === undefined || input.sourceId === '' ? undefined : input.sourceId,
    category: input.category,
    orderBy: 'collectedAt',
    direction: 'desc',
    limit: input.limit ?? NEWS_PAGE_SIZE,
  };
}

/** Every review event recorded against one item, newest first (P4-07). */
export function reviewHistoryQuery(newsItemId: string): ReviewHistoryQuerySpec {
  return {
    kind: 'reviewEvents',
    newsItemId,
    orderBy: 'at',
    direction: 'desc',
    limit: REVIEW_HISTORY_LIMIT,
  };
}

export interface IndexField {
  readonly fieldPath: string;
  readonly order: 'ASCENDING' | 'DESCENDING';
}

/**
 * The composite index a spec needs (firestore.indexes.json shape).
 *
 * Firestore serves a query from a composite index built from its equality filters in
 * ascending order followed by its sort field. Filtering on a single field and sorting
 * by that same field needs no composite index — the single-field index covers it — so a
 * spec with one equality field and an orderBy on a second field is the smallest case
 * that does require one here.
 */
export function requiredIndexFields(spec: DashboardQuerySpec): IndexField[] {
  switch (spec.kind) {
    case 'news': {
      const fields: IndexField[] = [{ fieldPath: 'status', order: 'ASCENDING' }];
      if (spec.sourceId !== undefined) {
        fields.push({ fieldPath: 'sourceId', order: 'ASCENDING' });
      }
      if (spec.category !== undefined) {
        fields.push({ fieldPath: 'category', order: 'ASCENDING' });
      }
      fields.push({ fieldPath: spec.orderBy, order: spec.direction === 'desc' ? 'DESCENDING' : 'ASCENDING' });
      return fields;
    }
    case 'reviewEvents': {
      return [
        { fieldPath: 'newsItemId', order: 'ASCENDING' },
        { fieldPath: spec.orderBy, order: spec.direction === 'desc' ? 'DESCENDING' : 'ASCENDING' },
      ];
    }
  }
}

/**
 * The published-item query the static site's snapshot uses (ADR-002, Phase 5). It is not a
 * dashboard query, but it shares the collection, so its index is committed here.
 */
export function publishedSnapshotQuery(): NewsListQuerySpec {
  return {
    kind: 'news',
    status: 'published',
    orderBy: 'publishedAt',
    direction: 'desc',
    limit: 200,
  };
}

/** Every combination of filters the dashboard offers, so each has its index committed. */
export const dashboardQuerySpecs: readonly DashboardQuerySpec[] = [
  newsListQuery({ status: 'pending_review' }),
  newsListQuery({ status: 'pending_review', sourceId: 'src-astro' }),
  newsListQuery({ status: 'pending_review', category: 'frontend' }),
  newsListQuery({ status: 'pending_review', sourceId: 'src-astro', category: 'frontend' }),
  newsListQuery({ status: 'approved' }),
  newsListQuery({ status: 'published' }),
  newsListQuery({ status: 'rejected' }),
  reviewHistoryQuery('news-0001'),
];
