import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import {
  newsItemSchema,
  newsSourceSchema,
  type NewsItemParsed,
  type NewsSourceParsed,
  type NewsStatus,
  type ReviewAction,
} from '@profause-web/shared';
import { buildReviewEvent } from './events.js';
import type { Changes } from './events.js';
import { diffFields } from './events.js';
import type { Operator } from './operator.js';
import { nextStatus, publishFields } from './transitions.js';

/**
 * The writes. Every document is validated against `packages/shared` before it is written
 * and after it is read, so the CLI can neither produce a document the site could not
 * consume nor act on one it does not understand.
 *
 * `reviewEvents` is append-only here by construction: the only method that touches it is
 * `create`, which fails on an existing id instead of overwriting a history entry.
 */

export const NEWS = 'news';
export const REVIEW_EVENTS = 'reviewEvents';
export const SOURCES = 'sources';

export class NotFoundError extends Error {
  override name = 'NotFoundError';
}

export class ValidationError extends Error {
  override name = 'ValidationError';
}

/** The fields a review action may change, in the order a diff should read. */
const REVIEWED_FIELDS = [
  'status',
  'slug',
  'publishedAt',
  'summary',
  'tags',
  'category',
  'coverImage',
  'reviewedAt',
  'reviewedBy',
  'updatedAt',
] as const;

/** Firestore rejects `undefined` anywhere in a document; the contract's optionals are `T | undefined`. */
function withoutUndefined<T extends Record<string, unknown>>(value: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (entry !== undefined) {
      out[key] = entry;
    }
  }
  return out;
}

function parseItem(data: unknown, where: string): NewsItemParsed {
  const parsed = newsItemSchema.safeParse(data);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((issue) => issue.path.join('.') || '(root)')
      .join(', ');
    throw new ValidationError(`${where} does not match the news contract: ${problems}`);
  }
  return parsed.data;
}

/**
 * The `list --status` query, exported so the index-vs-query table derives its tuples from
 * this object rather than from a second hand-written description of it.
 */
export function listQuery(db: Firestore, status: NewsStatus) {
  return db.collection(NEWS).where('status', '==', status).orderBy('publishedAt', 'desc');
}

export async function listByStatus(db: Firestore, status: NewsStatus): Promise<NewsItemParsed[]> {
  const snapshot = await listQuery(db, status).get();
  return snapshot.docs.map((doc) => parseItem(doc.data(), `${NEWS}/${doc.id}`));
}

export async function readItem(db: Firestore, id: string): Promise<NewsItemParsed> {
  const snapshot = await db.collection(NEWS).doc(id).get();
  if (!snapshot.exists) {
    throw new NotFoundError(`no news item with id ${JSON.stringify(id)}`);
  }
  return parseItem(snapshot.data(), `${NEWS}/${id}`);
}

export async function listEvents(db: Firestore, newsItemId: string) {
  const snapshot = await db
    .collection(REVIEW_EVENTS)
    .where('newsItemId', '==', newsItemId)
    .orderBy('at', 'asc')
    .get();
  return snapshot.docs.map((doc) => doc.data());
}

export interface Edits {
  summary?: string | undefined;
  tags?: string[] | undefined;
  category?: string | undefined;
  coverImage?: string | undefined;
}

export interface ActionInput {
  action: ReviewAction;
  id: string;
  operator: Operator;
  /** ISO 8601 with an offset; the command layer's single source of "now". */
  at: string;
  slug?: string | undefined;
  note?: string | undefined;
  edits?: Edits | undefined;
}

export interface ActionResult {
  before: NewsItemParsed;
  item: NewsItemParsed;
  event: ReturnType<typeof buildReviewEvent>;
  changes: Changes;
}

function applyEdits(before: NewsItemParsed, edits: Edits): Record<string, unknown> {
  const next: Record<string, unknown> = { ...before };
  if (edits.summary !== undefined) next.summary = edits.summary;
  if (edits.tags !== undefined) next.tags = edits.tags;
  if (edits.category !== undefined) next.category = edits.category;
  if (edits.coverImage !== undefined) next.coverImage = edits.coverImage;
  return next;
}

/**
 * One review action: read, guard the transition, write the item and append the event in the
 * same transaction. The guard is `transitions.nextStatus`, and `publishFields` is the only
 * way `slug` and `publishedAt` are produced, so no command can compose a published item
 * without a slug.
 */
export async function applyAction(db: Firestore, input: ActionInput): Promise<ActionResult> {
  const ref = db.collection(NEWS).doc(input.id);

  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists) {
      throw new NotFoundError(`no news item with id ${JSON.stringify(input.id)}`);
    }
    const before = parseItem(snapshot.data(), `${NEWS}/${input.id}`);

    const to = nextStatus(input.action, before.status);
    let next: Record<string, unknown> = { ...before };

    if (input.action === 'publish') {
      Object.assign(next, publishFields(input.slug ?? '', input.at));
    }
    if (input.action === 'edit') {
      next = applyEdits(before, input.edits ?? {});
    }

    if (to !== before.status) {
      next.status = to;
      next.reviewedAt = input.at;
      next.reviewedBy = input.operator.name;
    }
    next.updatedAt = input.at;

    const parsed = parseItem(withoutUndefined(next), `${NEWS}/${input.id} after ${input.action}`);
    const changes = diffFields(
      before as unknown as Record<string, unknown>,
      parsed as unknown as Record<string, unknown>,
      REVIEWED_FIELDS,
    );

    const event = buildReviewEvent({
      newsItemId: input.id,
      action: input.action,
      operator: input.operator,
      at: input.at,
      note: input.note,
      changes,
    });

    transaction.set(ref, withoutUndefined(parsed));
    // create, not set: an id collision must fail rather than rewrite history.
    transaction.create(db.collection(REVIEW_EVENTS).doc(event.id), event);

    return { before, item: parsed, event, changes };
  });
}

export async function listSources(db: Firestore): Promise<NewsSourceParsed[]> {
  const snapshot = await db.collection(SOURCES).orderBy('name').get();
  return snapshot.docs.map((doc) => {
    const parsed = newsSourceSchema.safeParse(doc.data());
    if (!parsed.success) {
      throw new ValidationError(`${SOURCES}/${doc.id} does not match the source contract`);
    }
    return parsed.data;
  });
}

export async function setSourceEnabled(
  db: Firestore,
  id: string,
  enabled: boolean,
): Promise<NewsSourceParsed> {
  const ref = db.collection(SOURCES).doc(id);
  const snapshot = await ref.get();
  if (!snapshot.exists) {
    throw new NotFoundError(`no source with id ${JSON.stringify(id)}`);
  }
  const parsed = newsSourceSchema.safeParse(snapshot.data());
  if (!parsed.success) {
    throw new ValidationError(`${SOURCES}/${id} does not match the source contract`);
  }
  const next = newsSourceSchema.parse({ ...parsed.data, enabled, updatedAt: undefined });
  await ref.set(withoutUndefined(next), { merge: false });
  return next;
}

export interface NewSource {
  name: string;
  feedUrl: string;
  categories: string[];
}

/**
 * A feed seeded by hand. Sources carry no `ReviewEvent`: the event log is about news items,
 * and a source change is not a review of one. The document is validated by the contract,
 * which is also what refuses a non-http(s) `feedUrl`.
 */
export async function addSource(db: Firestore, input: NewSource): Promise<NewsSourceParsed> {
  const ref = db.collection(SOURCES).doc();
  const parsed = newsSourceSchema.safeParse({
    id: ref.id,
    name: input.name,
    feedUrl: input.feedUrl,
    enabled: true,
    categories: input.categories,
  });
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || '(root)'} (${issue.message})`)
      .join('; ');
    throw new ValidationError(`the source is not valid: ${problems}`);
  }
  await ref.create(parsed.data);
  return parsed.data;
}

/** Exported for the tests that assert a timestamp field is a server value, not a string. */
export const serverTimestamp = FieldValue.serverTimestamp;
