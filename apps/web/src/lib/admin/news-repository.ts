import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit as limitTo,
  orderBy,
  query,
  updateDoc,
  where,
  writeBatch,
  type Firestore,
  type Query,
  type DocumentData,
} from 'firebase/firestore';
import {
  newsItemBaseSchema,
  newsItemSchema,
  newsSourceSchema,
  reviewEventSchema,
  type NewsCategory,
  type NewsItem,
  type NewsSource,
  type NewsStatus,
  type ReviewAction,
  type ReviewEvent,
} from '@profause-web/shared';
import { newsListQuery, reviewHistoryQuery, type NewsListQuerySpec, type ReviewHistoryQuerySpec } from './queries';
import { fail, succeed, toAdminError, validationError, type AdminResult } from './errors';

/**
 * The repository layer — P4-03. Client SDK only; the Admin SDK is not importable here
 * (docs/ARCHITECTURE.md §7), and authorization is the rules, not these functions.
 *
 * Shapes come from `./queries.ts`, which is also what the committed indexes are checked
 * against, so a change here that needs an index fails `indexes.test.ts` rather than a
 * dashboard query at runtime.
 *
 * Every function resolves to `AdminResult`: a failure is a value the UI renders, not a
 * rejected promise someone has to remember to catch.
 */

export interface NewsPage {
  items: NewsItem[];
  /** Documents that do not satisfy the contract; skipped, counted, and shown to the editor. */
  invalidCount: number;
}

/** Translates a page specification into the Firestore query it describes. */
export function buildNewsQuery(db: Firestore, spec: NewsListQuerySpec): Query<DocumentData> {
  return query(
    collection(db, 'news'),
    where('status', '==', spec.status),
    ...(spec.sourceId === undefined ? [] : [where('sourceId', '==', spec.sourceId)]),
    ...(spec.category === undefined ? [] : [where('category', '==', spec.category)]),
    orderBy(spec.orderBy, spec.direction),
    limitTo(spec.limit),
  );
}

export function buildReviewHistoryQuery(
  db: Firestore,
  spec: ReviewHistoryQuerySpec,
): Query<DocumentData> {
  return query(
    collection(db, 'reviewEvents'),
    where('newsItemId', '==', spec.newsItemId),
    orderBy(spec.orderBy, spec.direction),
    limitTo(spec.limit),
  );
}

/**
 * Parses a document into the contract. A document written by an older version of the
 * ingestion code, or by hand in the console, is dropped rather than rendered half-typed —
 * and the count is reported so the editor knows the list is incomplete.
 */
export function parseNewsDocument(id: string, data: Record<string, unknown>): NewsItem | null {
  const parsed = newsItemSchema.safeParse({ ...data, id });
  return parsed.success ? parsed.data : null;
}

export function parseReviewEventDocument(
  id: string,
  data: Record<string, unknown>,
): ReviewEvent | null {
  const parsed = reviewEventSchema.safeParse({ ...data, id });
  return parsed.success ? parsed.data : null;
}

export function parseSourceDocument(id: string, data: Record<string, unknown>): NewsSource | null {
  const parsed = newsSourceSchema.safeParse({ ...data, id });
  return parsed.success ? parsed.data : null;
}

export async function listNews(db: Firestore, spec: NewsListQuerySpec): Promise<AdminResult<NewsPage>> {
  try {
    const snapshot = await getDocs(buildNewsQuery(db, spec));
    const items: NewsItem[] = [];
    let invalidCount = 0;

    for (const document of snapshot.docs) {
      const item = parseNewsDocument(document.id, document.data());
      if (item === null) {
        invalidCount += 1;
      } else {
        items.push(item);
      }
    }

    return succeed({ items, invalidCount });
  } catch (error) {
    return fail(toAdminError(error));
  }
}

export async function getNewsItem(db: Firestore, newsId: string): Promise<AdminResult<NewsItem | null>> {
  try {
    const snapshot = await getDoc(doc(db, 'news', newsId));
    if (!snapshot.exists()) {
      return succeed(null);
    }
    const item = parseNewsDocument(snapshot.id, snapshot.data());
    return item === null
      ? fail(validationError(`The document news/${newsId} does not match the news contract.`))
      : succeed(item);
  } catch (error) {
    return fail(toAdminError(error));
  }
}

export async function listReviewHistory(
  db: Firestore,
  newsItemId: string,
): Promise<AdminResult<ReviewEvent[]>> {
  try {
    const snapshot = await getDocs(buildReviewHistoryQuery(db, reviewHistoryQuery(newsItemId)));
    const events: ReviewEvent[] = [];

    for (const document of snapshot.docs) {
      const event = parseReviewEventDocument(document.id, document.data());
      if (event !== null) {
        events.push(event);
      }
    }

    return succeed(events);
  } catch (error) {
    return fail(toAdminError(error));
  }
}

export async function listSources(db: Firestore): Promise<AdminResult<NewsSource[]>> {
  try {
    // The source registry is a short editorial list, so it is read whole and filtered in
    // the browser — no composite index for an enabled/disabled toggle (docs/FIREBASE.md §2).
    const snapshot = await getDocs(
      query(collection(db, 'sources'), orderBy('name', 'asc'), limitTo(200)),
    );
    const sources: NewsSource[] = [];

    for (const document of snapshot.docs) {
      const source = parseSourceDocument(document.id, document.data());
      if (source !== null) {
        sources.push(source);
      }
    }

    return succeed(sources);
  } catch (error) {
    return fail(toAdminError(error));
  }
}

export async function setSourceEnabled(
  db: Firestore,
  sourceId: string,
  enabled: boolean,
): Promise<AdminResult<{ sourceId: string; enabled: boolean }>> {
  try {
    await updateDoc(doc(db, 'sources', sourceId), { enabled });
    return succeed({ sourceId, enabled });
  } catch (error) {
    return fail(toAdminError(error));
  }
}

export interface ReviewEdits {
  title?: string | undefined;
  summary?: string | undefined;
  category?: NewsCategory | undefined;
  slug?: string | undefined;
  /** Storage download URL or a site-relative path; validated against the contract. */
  coverImage?: string | undefined;
}

export interface ReviewRequest {
  item: NewsItem;
  action: ReviewAction;
  actor: { uid: string; email: string };
  /** Free text recorded on the event (why the item was rejected, for instance). */
  note?: string | undefined;
  /** Field edits recorded on the event and applied to the item. */
  edits?: ReviewEdits | undefined;
}

export interface ReviewReceipt {
  eventId: string;
  status: NewsStatus;
  /** Fields the item gained beyond the event itself. */
  changed: string[];
}

function nextStatus(action: ReviewAction): NewsStatus | null {
  switch (action) {
    case 'approve':
      return 'approved';
    case 'reject':
      return 'rejected';
    case 'publish':
      return 'published';
    case 'unpublish':
      return 'approved';
    case 'edit':
      return null;
  }
}

/**
 * Records an editorial action: one append-only `reviewEvents` document plus the item
 * update, in a single batch so a refusal from the rules leaves neither behind.
 *
 * No code path reaches `status: "published"` without this function being called for the
 * `publish` action by an administrator, and `publish` without a slug is refused here as
 * well as in the rules (invariant 3).
 */
export async function recordReview(
  db: Firestore,
  request: ReviewRequest,
): Promise<AdminResult<ReviewReceipt>> {
  const { item, action, actor } = request;
  const now = new Date().toISOString();
  const edits = request.edits ?? {};

  const status = nextStatus(action);
  const slug = edits.slug ?? item.slug;

  if (action === 'publish' && (slug === undefined || slug.trim() === '')) {
    return fail(
      validationError('A published item needs a slug: set one before publishing.'),
    );
  }

  const itemChanges: Record<string, unknown> = {
    reviewedAt: now,
    reviewedBy: actor.uid,
    updatedAt: now,
  };
  if (status !== null) {
    itemChanges['status'] = status;
  }
  if (action === 'publish') {
    itemChanges['slug'] = slug;
  }
  if (edits.title !== undefined) {
    itemChanges['title'] = edits.title;
  }
  if (edits.summary !== undefined) {
    itemChanges['summary'] = edits.summary;
  }
  if (edits.category !== undefined) {
    itemChanges['category'] = edits.category;
  }
  if (edits.slug !== undefined) {
    itemChanges['slug'] = edits.slug;
  }
  if (edits.coverImage !== undefined) {
    // The same narrowing the contract applies (docs/ARCHITECTURE.md §5): a site-relative
    // path or an http(s) URL. The rules cannot check this, so refusing it here is the only
    // thing standing between a hostile feed value and a rendered `javascript:` href.
    // The contract's own field schema, taken from the contract rather than restated:
    // `coverImageSchema` is not re-exported from the shared barrel (packages/shared is
    // lead-owned), so it is reached through the base object it is a field of.
    const cover = newsItemBaseSchema.shape.coverImage.safeParse(edits.coverImage);
    if (!cover.success) {
      return fail(
        validationError('A cover must be a site-relative path (/…) or an http(s) URL.'),
      );
    }
    itemChanges['coverImage'] = cover.data;
  }

  const changes: Record<string, { before: unknown; after: unknown }> = {};
  for (const [field, after] of Object.entries(itemChanges)) {
    const before = (item as unknown as Record<string, unknown>)[field];
    if (before !== after) {
      // Firestore rejects `undefined` inside a document, and a field that did not exist
      // before is recorded as null rather than dropped: the event should say what changed.
      changes[field] = { before: before ?? null, after: after ?? null };
    }
  }

  const batch = writeBatch(db);
  const eventRef = doc(collection(db, 'reviewEvents'));
  const event: ReviewEvent = {
    id: eventRef.id,
    newsItemId: item.id,
    action,
    actorUid: actor.uid,
    actorEmail: actor.email,
    at: now,
    note: request.note,
    changes,
  };

  // `note: undefined` cannot be written; build the document without absent keys.
  const eventDocument: Record<string, unknown> = { ...event };
  if (request.note === undefined) {
    delete eventDocument['note'];
  }

  batch.update(doc(db, 'news', item.id), itemChanges);
  batch.set(eventRef, eventDocument);

  try {
    await batch.commit();
  } catch (error) {
    return fail(toAdminError(error));
  }

  return succeed({
    eventId: eventRef.id,
    status: status ?? item.status,
    changed: Object.keys(changes),
  });
}

/** Convenience for the dashboard's filter bar: the specs it can ask for. */
export function pendingReviewQuery(sourceId?: string, category?: NewsCategory): NewsListQuerySpec {
  return newsListQuery({ status: 'pending_review', sourceId, category });
}
