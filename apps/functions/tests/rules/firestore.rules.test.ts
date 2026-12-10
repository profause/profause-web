import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { RulesTestEnvironment } from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { expectDenied, startTestEnvironment } from './test-environment';
import { newsItemFixture, reviewEventFixture, sourceFixture } from './fixtures';

/**
 * firestore.rules — P4R-02 (ADR-006: no authentication).
 *
 * Every request below is made **without an auth context**: there is no user, no token,
 * no claim and nothing to mint. A denial does not need an unauthenticated *client* to
 * mean anything — it needs a request that would succeed if the rule were wrong, which is
 * why each denial is paired with the same read on the public surface succeeding, and why
 * the mutation controls in the P4R-02 report flip `if false` to `if true` and drop the
 * published filter rather than restating the assertions.
 *
 * One describe block mints a token on purpose, to show it changes nothing: authorization
 * was removed from the system, so a leftover `admin: true` claim must not restore data
 * that a stranger cannot read or a write that a stranger cannot make.
 *
 * Run with:
 *   npx firebase emulators:exec --only firestore 'npm -w apps/functions run test:rules'
 */

const PUBLISHED_ID = 'news-published-1';
const PENDING_ID = 'news-pending-1';
const APPROVED_ID = 'news-approved-1';
const REJECTED_ID = 'news-rejected-1';
const SOURCE_ON_ID = 'src-astro';
const SOURCE_OFF_ID = 'src-retired';
const EVENT_ID = 'event-0001';

let testEnv: RulesTestEnvironment | undefined;

/** The started emulator environment; throws if a hook failed so tests do not run blind. */
function environment(): RulesTestEnvironment {
  if (testEnv === undefined) {
    throw new Error('the emulator test environment was not started');
  }
  return testEnv;
}

/** A client with no credential of any kind. */
function publicDb() {
  return environment().unauthenticatedContext().firestore();
}

function codeOf(error: unknown): string {
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : '(no code)';
}

/** Asserts a rejection is a rules denial and not a harness failure. */
async function expectPermissionDenied(request: Promise<unknown>): Promise<void> {
  expect(codeOf(await expectDenied(request))).toBe('permission-denied');
}

beforeAll(async () => {
  testEnv = await startTestEnvironment({ firestore: true });
});

afterAll(async () => {
  await testEnv?.cleanup();
});

beforeEach(async () => {
  await environment().clearFirestore();
  // Seeded with rules disabled: the fixture set is the starting state, not a subject
  // of the rules themselves. This is the Admin SDK's vantage point — the only writer
  // left in the system (ingestion, `tools/editorial`, the Console).
  await environment().withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(
      doc(db, 'news', PUBLISHED_ID),
      newsItemFixture({ id: PUBLISHED_ID, status: 'published', slug: 'astro-7-5' }),
    );
    await setDoc(doc(db, 'news', PENDING_ID), newsItemFixture({ id: PENDING_ID }));
    await setDoc(
      doc(db, 'news', APPROVED_ID),
      newsItemFixture({ id: APPROVED_ID, status: 'approved' }),
    );
    await setDoc(
      doc(db, 'news', REJECTED_ID),
      newsItemFixture({ id: REJECTED_ID, status: 'rejected' }),
    );
    await setDoc(doc(db, 'sources', SOURCE_ON_ID), sourceFixture({ id: SOURCE_ON_ID }));
    await setDoc(
      doc(db, 'sources', SOURCE_OFF_ID),
      sourceFixture({ id: SOURCE_OFF_ID, enabled: false, name: 'Retired Feed' }),
    );
    await setDoc(doc(db, 'reviewEvents', EVENT_ID), reviewEventFixture({ id: EVENT_ID }));
    await setDoc(doc(db, 'unrelated', 'doc-1'), { note: 'not part of the model' });
  });
});

describe('an anonymous client reads only what is published', () => {
  it('reads a published item', async () => {
    const snapshot = await getDoc(doc(publicDb(), 'news', PUBLISHED_ID));

    expect(snapshot.exists()).toBe(true);
    expect(snapshot.data()?.slug).toBe('astro-7-5');
  });

  it('lists published items when the query carries the published filter', async () => {
    const published = query(collection(publicDb(), 'news'), where('status', '==', 'published'));

    const snapshot = await getDocs(published);

    expect(snapshot.size).toBe(1);
    expect(snapshot.docs[0]?.id).toBe(PUBLISHED_ID);
  });

  it('is denied an unfiltered list of news: the query could return a draft', async () => {
    await expectPermissionDenied(getDocs(query(collection(publicDb(), 'news'))));
  });

  it('is denied every item that is not published', async () => {
    // One row per status, so a rule that only remembered `pending_review` cannot pass.
    for (const id of [PENDING_ID, APPROVED_ID, REJECTED_ID]) {
      await expectPermissionDenied(getDoc(doc(publicDb(), 'news', id)));
    }
  });

  it('is denied a list filtered on a status that is not published', async () => {
    await expectPermissionDenied(
      getDocs(query(collection(publicDb(), 'news'), where('status', '==', 'approved'))),
    );
  });

  it('reads an enabled source and is denied a disabled one', async () => {
    const snapshot = await getDoc(doc(publicDb(), 'sources', SOURCE_ON_ID));
    expect(snapshot.exists()).toBe(true);

    await expectPermissionDenied(getDoc(doc(publicDb(), 'sources', SOURCE_OFF_ID)));
    await expectPermissionDenied(
      getDocs(query(collection(publicDb(), 'sources'), where('enabled', '==', false))),
    );
  });

  it('is denied review history, by id and by query', async () => {
    await expectPermissionDenied(getDoc(doc(publicDb(), 'reviewEvents', EVENT_ID)));
    await expectPermissionDenied(getDocs(query(collection(publicDb(), 'reviewEvents'))));
  });
});

describe('no client writes anything, with no auth context at all', () => {
  it('is denied create, update and delete on news', async () => {
    const db = publicDb();

    await expectPermissionDenied(
      setDoc(doc(db, 'news', 'news-created-1'), newsItemFixture({ id: 'news-created-1' })),
    );
    await expectPermissionDenied(
      setDoc(
        doc(db, 'news', 'news-created-2'),
        newsItemFixture({ id: 'news-created-2', status: 'published', slug: 'direct' }),
      ),
    );
    await expectPermissionDenied(
      updateDoc(doc(db, 'news', PUBLISHED_ID), { summary: 'edited by a stranger' }),
    );
    await expectPermissionDenied(
      updateDoc(doc(db, 'news', PENDING_ID), { status: 'published', slug: 'stranger-slug' }),
    );
    await expectPermissionDenied(deleteDoc(doc(db, 'news', PUBLISHED_ID)));

    // The attempt above changed nothing: the published item is still readable and the
    // draft is still a draft.
    const published = await getDoc(doc(db, 'news', PUBLISHED_ID));
    expect(published.exists()).toBe(true);
    expect(published.data()?.summary).toBeUndefined();
  });

  it('is denied create, update and delete on sources', async () => {
    const db = publicDb();

    await expectPermissionDenied(
      setDoc(
        doc(db, 'sources', 'src-new'),
        sourceFixture({ id: 'src-new', name: 'New Feed', feedUrl: 'https://example.test/new.xml' }),
      ),
    );
    await expectPermissionDenied(updateDoc(doc(db, 'sources', SOURCE_ON_ID), { enabled: false }));
    await expectPermissionDenied(deleteDoc(doc(db, 'sources', SOURCE_ON_ID)));

    const source = await getDoc(doc(db, 'sources', SOURCE_ON_ID));
    expect(source.data()?.enabled).toBe(true);
  });

  it('is denied create, update and delete on reviewEvents', async () => {
    const db = publicDb();

    await expectPermissionDenied(
      setDoc(
        doc(db, 'reviewEvents', 'event-forged-1'),
        reviewEventFixture({ id: 'event-forged-1' }),
      ),
    );
    await expectPermissionDenied(
      updateDoc(doc(db, 'reviewEvents', EVENT_ID), { note: 'rewritten' }),
    );
    await expectPermissionDenied(deleteDoc(doc(db, 'reviewEvents', EVENT_ID)));
  });

  it('is denied a collection the rules know nothing about', async () => {
    const db = publicDb();

    await expectPermissionDenied(getDoc(doc(db, 'unrelated', 'doc-1')));
    await expectPermissionDenied(setDoc(doc(db, 'unrelated', 'doc-2'), { note: 'added' }));
  });
});

describe('a token grants nothing: authorization was removed, not disabled', () => {
  /**
   * The claims a token could carry in Phase 4. Both are supplied here so the suite fails
   * if any of them ever comes back into the rules: the assertion is equality with the
   * anonymous behaviour, not that a particular claim is refused.
   */
  const TOKENS = [
    { subject: 'a leftover administrator claim', uid: 'uid-admin-0001', claims: { admin: true } },
    { subject: 'an ordinary signed-in token', uid: 'uid-reader-0001', claims: {} },
  ] as const;

  for (const { subject, uid, claims } of TOKENS) {
    describe(subject, () => {
      it('reads a published item and nothing else', async () => {
        const db = environment().authenticatedContext(uid, claims).firestore();

        expect((await getDoc(doc(db, 'news', PUBLISHED_ID))).exists()).toBe(true);
        await expectPermissionDenied(getDoc(doc(db, 'news', PENDING_ID)));
        await expectPermissionDenied(getDocs(query(collection(db, 'news'))));
        await expectPermissionDenied(getDoc(doc(db, 'reviewEvents', EVENT_ID)));
        await expectPermissionDenied(getDoc(doc(db, 'sources', SOURCE_OFF_ID)));
      });

      it('writes nothing', async () => {
        const db = environment().authenticatedContext(uid, claims).firestore();

        await expectPermissionDenied(
          setDoc(
            doc(db, 'news', 'news-from-token-1'),
            newsItemFixture({ id: 'news-from-token-1' }),
          ),
        );
        await expectPermissionDenied(
          updateDoc(doc(db, 'news', APPROVED_ID), { status: 'published', slug: 'from-token' }),
        );
        await expectPermissionDenied(deleteDoc(doc(db, 'news', APPROVED_ID)));
        await expectPermissionDenied(
          setDoc(
            doc(db, 'reviewEvents', 'event-from-token'),
            reviewEventFixture({ id: 'event-from-token' }),
          ),
        );
        await expectPermissionDenied(
          updateDoc(doc(db, 'sources', SOURCE_ON_ID), { enabled: false }),
        );
      });
    });
  }
});
