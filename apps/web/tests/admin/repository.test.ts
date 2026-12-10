import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, setDoc, type Firestore } from 'firebase/firestore';
import { newsItemSchema } from '@profause-web/shared';
import { expectDenied, startTestEnvironment } from '../rules/test-environment';
import {
  ADMIN_CLAIMS,
  ADMIN_EMAIL,
  ADMIN_UID,
  READER_CLAIMS,
  USER_UID,
  newsItemFixture,
  sourceFixture,
} from '../rules/fixtures';
import {
  getNewsItem,
  listNews,
  listReviewHistory,
  listSources,
  recordReview,
  setSourceEnabled,
} from '../../src/lib/admin/news-repository';
import { newsListQuery, reviewHistoryQuery } from '../../src/lib/admin/queries';

/**
 * P4-03: the repository layer against the Firestore emulator, with the deployed rules in
 * force. The queries here are the dashboard's real queries, so this also proves the
 * committed index shapes are the ones the SDK builds, and that a signed-in non-admin gets
 * an error value (`denied: true`) rather than data.
 *
 * Run with:
 *   firebase emulators:exec --only firestore,storage 'npm -w apps/web run test:rules'
 */

const NEWS_ID = 'news-' + 'b'.repeat(20);
const APPROVED_ID = 'news-approved-1';
const PUBLISHED_ID = 'news-published-1';
const JUNK_ID = 'news-junk-1';
const SOURCE_ID = 'src-astro';

let testEnv: RulesTestEnvironment | undefined;

function environment(): RulesTestEnvironment {
  if (testEnv === undefined) {
    throw new Error('the emulator test environment was not started');
  }
  return testEnv;
}

/**
 * `@firebase/rules-unit-testing` returns the compat-typed handle, which is the same
 * Firestore instance at runtime; only the nominal type differs from the modular import the
 * repository uses.
 */
function asModular(db: unknown): Firestore {
  return db as Firestore;
}

function adminDb(): Firestore {
  return asModular(environment().authenticatedContext(ADMIN_UID, ADMIN_CLAIMS).firestore());
}

function readerDb(): Firestore {
  return asModular(environment().authenticatedContext(USER_UID, READER_CLAIMS).firestore());
}

function publicDb(): Firestore {
  return asModular(environment().unauthenticatedContext().firestore());
}

beforeAll(async () => {
  testEnv = await startTestEnvironment({ firestore: true });
});

afterAll(async () => {
  await testEnv?.cleanup();
});

beforeEach(async () => {
  await environment().clearFirestore();
  await environment().withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, 'news', NEWS_ID), newsItemFixture({ id: NEWS_ID }));
    await setDoc(
      doc(db, 'news', APPROVED_ID),
      newsItemFixture({ id: APPROVED_ID, status: 'approved', slug: 'astro-7-5' }),
    );
    await setDoc(
      doc(db, 'news', PUBLISHED_ID),
      newsItemFixture({ id: PUBLISHED_ID, status: 'published', slug: 'astro-7-5-runtime' }),
    );
    // A document that does not match the contract, as an old ingestion run could leave:
    // it has a status, so the queue query returns it, and the repository must count it
    // rather than render half a news item.
    // `collectedAt` is set so the queue query returns it: a document missing the sort
    // field would be invisible to the query and prove nothing about the parser.
    await setDoc(doc(db, 'news', JUNK_ID), {
      status: 'pending_review',
      collectedAt: '2026-12-09T12:00:00Z',
      title: 'half a document',
    });
    await setDoc(doc(db, 'sources', SOURCE_ID), sourceFixture({ id: SOURCE_ID }));
  });
});

describe('listNews', () => {
  it('reads the review queue as an administrator', async () => {
    const result = await listNews(adminDb(), newsListQuery({ status: 'pending_review' }));

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // Only the contract-valid item is rendered; the junk fixture in this queue is
    // counted instead (its own test below asserts the counting).
    expect(result.data.items.map((item) => item.id)).toEqual([NEWS_ID]);
    expect(result.data.invalidCount).toBe(1);
  });

  it('counts documents that break the contract instead of rendering them', async () => {
    const result = await listNews(adminDb(), newsListQuery({ status: 'pending_review' }));

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.items.map((item) => item.id)).toEqual([NEWS_ID]);
    expect(result.data.invalidCount).toBe(1);

    // Reading one directly is an error, not a half-typed item.
    const junk = await getNewsItem(adminDb(), JUNK_ID);
    expect(junk.ok).toBe(false);
    if (!junk.ok) {
      expect(junk.error.message).toContain('does not match the news contract');
    }
  });

  it('narrows by source and category with the committed indexes', async () => {
    const bySource = await listNews(
      adminDb(),
      newsListQuery({ status: 'pending_review', sourceId: SOURCE_ID }),
    );
    const byCategory = await listNews(
      adminDb(),
      newsListQuery({ status: 'pending_review', category: 'frontend' }),
    );
    const byBoth = await listNews(
      adminDb(),
      newsListQuery({ status: 'pending_review', sourceId: SOURCE_ID, category: 'frontend' }),
    );

    for (const result of [bySource, byCategory, byBoth]) {
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.data.items.map((item) => item.id)).toEqual([NEWS_ID]);
      }
    }

    // A category the fixture is not in returns nothing, so the filter is doing work.
    const empty = await listNews(
      adminDb(),
      newsListQuery({ status: 'pending_review', category: 'databases' }),
    );
    expect(empty.ok && empty.data.items).toEqual([]);
  });

  it('surfaces a denial as an error value for a signed-in non-admin, and returns no items', async () => {
    const result = await listNews(readerDb(), newsListQuery({ status: 'pending_review' }));

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe('permission-denied');
    expect(result.error.denied).toBe(true);
    expect(result.error.message).toContain('not authorized');
  });

  it('lets the public read the published queue and nothing else', async () => {
    const published = await listNews(publicDb(), newsListQuery({ status: 'published' }));
    const pending = await listNews(publicDb(), newsListQuery({ status: 'pending_review' }));

    expect(published.ok && published.data.items.map((item) => item.id)).toEqual([PUBLISHED_ID]);
    expect(pending.ok).toBe(false);
  });
});

describe('recordReview', () => {
  it('approves an item and appends the event in one batch', async () => {
    const db = adminDb();
    const item = newsItemFixture({ id: NEWS_ID });

    const result = await recordReview(db, {
      item,
      action: 'approve',
      actor: { uid: ADMIN_UID, email: ADMIN_EMAIL },
      note: 'Good source',
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.status).toBe('approved');

    const stored = await getNewsItem(db, NEWS_ID);
    expect(stored.ok && stored.data?.status).toBe('approved');
    expect(stored.ok && stored.data?.reviewedBy).toBe(ADMIN_UID);

    const history = await listReviewHistory(db, NEWS_ID);
    expect(history.ok && history.data).toHaveLength(1);
    expect(history.ok && history.data[0]?.action).toBe('approve');
    expect(history.ok && history.data[0]?.note).toBe('Good source');
    expect(history.ok && history.data[0]?.changes?.['status']).toEqual({
      before: 'pending_review',
      after: 'approved',
    });
  });

  it('publishes only with a slug, and refuses before writing anything', async () => {
    const db = adminDb();
    const withoutSlug = newsItemFixture({ id: NEWS_ID, status: 'approved' });

    const refused = await recordReview(db, {
      item: withoutSlug,
      action: 'publish',
      actor: { uid: ADMIN_UID, email: ADMIN_EMAIL },
    });

    expect(refused.ok).toBe(false);
    if (!refused.ok) {
      expect(refused.error.message).toContain('slug');
    }
    // Nothing was written: no event, and the item is still pending_review.
    const historyAfterRefusal = await listReviewHistory(db, NEWS_ID);
    expect(historyAfterRefusal.ok && historyAfterRefusal.data).toEqual([]);
    const stored = await getNewsItem(db, NEWS_ID);
    expect(stored.ok && stored.data?.status).toBe('pending_review');

    const published = await recordReview(db, {
      item: newsItemFixture({ id: NEWS_ID, status: 'approved', slug: 'a-slug' }),
      action: 'publish',
      actor: { uid: ADMIN_UID, email: ADMIN_EMAIL },
    });

    expect(published.ok && published.data.status).toBe('published');
    const afterPublish = await getNewsItem(db, NEWS_ID);
    expect(afterPublish.ok && afterPublish.data?.slug).toBe('a-slug');
  });

  it('records an edit without changing the status', async () => {
    const db = adminDb();

    const result = await recordReview(db, {
      item: newsItemFixture({ id: NEWS_ID }),
      action: 'edit',
      actor: { uid: ADMIN_UID, email: ADMIN_EMAIL },
      edits: { summary: 'Editor-written summary.', category: 'security' },
    });

    expect(result.ok && result.data.status).toBe('pending_review');
    const stored = await getNewsItem(db, NEWS_ID);
    expect(stored.ok && stored.data?.summary).toBe('Editor-written summary.');
    expect(stored.ok && stored.data?.category).toBe('security');
  });

  it('persists a cover on the item and records it on the event', async () => {
    // The upload half of P4-05 leaves an object in Storage that nothing points at unless
    // this write happens, so the assertion on the stored field is the one that matters.
    // Dropping `coverImage` from `itemChanges` in the repository fails this test.
    const db = adminDb();
    const cover = 'https://storage.example.test/v0/b/example/o/news%2Fcovers%2Fnews.png?alt=media';

    const result = await recordReview(db, {
      item: newsItemFixture({ id: NEWS_ID }),
      action: 'edit',
      actor: { uid: ADMIN_UID, email: ADMIN_EMAIL },
      edits: { coverImage: cover },
    });

    expect(result.ok).toBe(true);
    // `changed` also carries the review bookkeeping fields; the cover is what this asserts.
    expect(result.ok && result.data.changed).toContain('coverImage');
    expect(result.ok && result.data.status).toBe('pending_review');

    const stored = await getNewsItem(db, NEWS_ID);
    expect(stored.ok && stored.data?.coverImage).toBe(cover);
    // Still a contract-valid document: the stored value survived the same narrowing a
    // reader applies, rather than being written raw.
    expect(stored.ok && newsItemSchema.safeParse(stored.data).success).toBe(true);

    const history = await listReviewHistory(db, NEWS_ID);
    expect(history.ok && history.data[0]?.changes?.['coverImage']).toEqual({
      before: null,
      after: cover,
    });

    // A site-relative path is the other accepted form, and replacing a cover records both
    // sides of the change.
    const replaced = await recordReview(db, {
      item: newsItemFixture({ id: NEWS_ID, coverImage: cover }),
      action: 'edit',
      actor: { uid: ADMIN_UID, email: ADMIN_EMAIL },
      edits: { coverImage: '/covers/news.png' },
    });

    expect(replaced.ok && replaced.data.changed).toContain('coverImage');
    const afterReplace = await getNewsItem(db, NEWS_ID);
    expect(afterReplace.ok && afterReplace.data?.coverImage).toBe('/covers/news.png');
    const afterHistory = await listReviewHistory(db, NEWS_ID);
    expect(afterHistory.ok && afterHistory.data[0]?.changes?.['coverImage']).toEqual({
      before: cover,
      after: '/covers/news.png',
    });
  });

  it('refuses a cover that is not a path or an http(s) URL, and writes nothing', async () => {
    // Negative control for the test above: the field is validated, so a hostile value
    // never reaches Firestore and no event is appended.
    const db = adminDb();

    const refused = await recordReview(db, {
      item: newsItemFixture({ id: NEWS_ID }),
      action: 'edit',
      actor: { uid: ADMIN_UID, email: ADMIN_EMAIL },
      edits: { coverImage: 'javascript:alert(1)' },
    });

    expect(refused.ok).toBe(false);
    if (!refused.ok) {
      expect(refused.error.message).toContain('cover');
    }

    const stored = await getNewsItem(db, NEWS_ID);
    expect(stored.ok && stored.data?.coverImage).toBeUndefined();
    const history = await listReviewHistory(db, NEWS_ID);
    expect(history.ok && history.data).toEqual([]);
  });

  it('returns the cover with the item the dashboard lists', async () => {
    // The dashboard renders `item.coverImage` and the public snapshot reads the same
    // document; a projection that dropped the field would be invisible in the tests above.
    const db = adminDb();
    const cover = 'https://storage.example.test/v0/b/example/o/news%2Fcovers%2Fnews.png?alt=media';
    const item = newsItemFixture({ id: NEWS_ID, coverImage: cover });
    await setDoc(doc(db, 'news', NEWS_ID), item);

    const listed = await listNews(db, newsListQuery({ status: 'pending_review' }));
    const found = listed.ok ? listed.data.items.find((entry) => entry.id === NEWS_ID) : undefined;
    expect(found?.coverImage).toBe(cover);
  });

  it('is refused for a signed-in non-admin, and writes nothing', async () => {
    const result = await recordReview(readerDb(), {
      item: newsItemFixture({ id: NEWS_ID }),
      action: 'approve',
      actor: { uid: USER_UID, email: 'reader@example.test' },
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.denied).toBe(true);
    }

    const history = await listReviewHistory(adminDb(), NEWS_ID);
    expect(history.ok && history.data).toEqual([]);
  });
});

describe('listReviewHistory and sources', () => {
  it('returns the history for one item only', async () => {
    const db = adminDb();
    await recordReview(db, {
      item: newsItemFixture({ id: NEWS_ID }),
      action: 'approve',
      actor: { uid: ADMIN_UID, email: ADMIN_EMAIL },
    });

    const other = await listReviewHistory(db, APPROVED_ID);
    expect(other.ok && other.data).toEqual([]);

    const mine = await listReviewHistory(db, NEWS_ID);
    expect(mine.ok && mine.data.map((event) => event.newsItemId)).toEqual([NEWS_ID]);
    // The query built from the spec is the one the index file describes.
    expect(reviewHistoryQuery(NEWS_ID).newsItemId).toBe(NEWS_ID);
  });

  it('lists sources for an administrator and toggles one', async () => {
    const db = adminDb();

    const sources = await listSources(db);
    expect(sources.ok && sources.data.map((source) => source.id)).toEqual([SOURCE_ID]);

    const toggled = await setSourceEnabled(db, SOURCE_ID, false);
    expect(toggled.ok && toggled.data.enabled).toBe(false);

    const after = await listSources(db);
    expect(after.ok && after.data[0]?.enabled).toBe(false);
  });

  it('keeps the source registry out of reach for a signed-in non-admin', async () => {
    // The public may read a *specific* enabled source, but the dashboard's unfiltered
    // list is denied whole: the rule's condition is `enabled == true` and this query does
    // not filter on it, so Firestore cannot prove every result qualifies.
    const listed = await listSources(readerDb());
    expect(listed.ok).toBe(false);
    if (!listed.ok) {
      expect(listed.error.code).toBe('permission-denied');
      expect(listed.error.denied).toBe(true);
    }

    const toggled = await setSourceEnabled(readerDb(), SOURCE_ID, false);
    expect(toggled.ok).toBe(false);
    if (!toggled.ok) {
      expect(toggled.error.denied).toBe(true);
    }
    await expectDenied(
      setDoc(
        doc(readerDb(), 'sources', SOURCE_ID),
        sourceFixture({ id: SOURCE_ID, enabled: false }),
      ),
    );
  });
});
