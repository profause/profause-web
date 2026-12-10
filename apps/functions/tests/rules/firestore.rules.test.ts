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
import {
  ADMIN_CLAIMS,
  ADMIN_UID,
  OTHER_ADMIN_EMAIL,
  OTHER_ADMIN_UID,
  READER_CLAIMS,
  USER_EMAIL,
  USER_UID,
  newsItemFixture,
  reviewEventFixture,
  sourceFixture,
} from './fixtures';

/**
 * firestore.rules — P4-04 (docs/BACKLOG.md).
 *
 * Every denial below is paired with a same-shaped request that an authorized token
 * makes successfully, so a rule that answers "deny" because of a typo, a missing
 * document or a broken harness cannot pass as a working negative test. Each denial
 * also asserts the reason (`permission-denied`), not just that a promise rejected.
 *
 * Run with:
 *   firebase emulators:exec --only firestore 'npm -w apps/functions run test:rules'
 */

const PUBLISHED_ID = 'news-published-1';
const PENDING_ID = 'news-pending-1';
const APPROVED_ID = 'news-approved-1';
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
  // of the rules themselves.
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
    await setDoc(doc(db, 'sources', SOURCE_ON_ID), sourceFixture({ id: SOURCE_ON_ID }));
    await setDoc(
      doc(db, 'sources', SOURCE_OFF_ID),
      sourceFixture({ id: SOURCE_OFF_ID, enabled: false, name: 'Retired Feed' }),
    );
    await setDoc(doc(db, 'reviewEvents', EVENT_ID), reviewEventFixture({ id: EVENT_ID }));
    await setDoc(doc(db, 'unrelated', 'doc-1'), { note: 'not part of the model' });
  });
});

describe('unauthenticated public reads', () => {
  it('may read a published item', async () => {
    const db = environment().unauthenticatedContext().firestore();

    await getDoc(doc(db, 'news', PUBLISHED_ID)).then((snapshot) => {
      expect(snapshot.exists()).toBe(true);
    });
  });

  it('may list published items when the query says so', async () => {
    const db = environment().unauthenticatedContext().firestore();
    const published = query(collection(db, 'news'), where('status', '==', 'published'));

    await getDocs(published).then((snapshot) => {
      expect(snapshot.size).toBe(1);
    });
  });

  it('may not read an item that is still pending review', async () => {
    const db = environment().unauthenticatedContext().firestore();

    await expectPermissionDenied(getDoc(doc(db, 'news', PENDING_ID)));
  });

  it('may not list the collection unfiltered: a query that could return drafts is denied', async () => {
    const db = environment().unauthenticatedContext().firestore();

    await expectPermissionDenied(getDocs(query(collection(db, 'news'))));
    // ... while the same query with the published filter above succeeds.
  });

  it('may read an enabled source and may not read a disabled one', async () => {
    const db = environment().unauthenticatedContext().firestore();

    await getDoc(doc(db, 'sources', SOURCE_ON_ID)).then((snapshot) => {
      expect(snapshot.exists()).toBe(true);
    });
    await expectPermissionDenied(getDoc(doc(db, 'sources', SOURCE_OFF_ID)));
  });

  it('may not read review history', async () => {
    const db = environment().unauthenticatedContext().firestore();

    await expectPermissionDenied(getDoc(doc(db, 'reviewEvents', EVENT_ID)));
  });

  it('may not write anything', async () => {
    const db = environment().unauthenticatedContext().firestore();

    await expectPermissionDenied(
      setDoc(doc(db, 'news', 'news-new-1'), newsItemFixture({ id: 'news-new-1' })),
    );
    await expectPermissionDenied(
      updateDoc(doc(db, 'news', PUBLISHED_ID), { summary: 'edited by the public' }),
    );
    await expectPermissionDenied(
      setDoc(doc(db, 'reviewEvents', 'event-new-1'), reviewEventFixture({ id: 'event-new-1' })),
    );
  });
});

describe('a signed-in user without the admin claim', () => {
  it('gets no data: every collection it may not see is denied', async () => {
    const db = environment().authenticatedContext(USER_UID, READER_CLAIMS).firestore();

    await expectPermissionDenied(getDoc(doc(db, 'news', PENDING_ID)));
    await expectPermissionDenied(getDocs(query(collection(db, 'news'))));
    await expectPermissionDenied(getDoc(doc(db, 'reviewEvents', EVENT_ID)));
    await expectPermissionDenied(getDocs(query(collection(db, 'reviewEvents'))));
    await expectPermissionDenied(getDoc(doc(db, 'sources', SOURCE_OFF_ID)));
    // Signed in changes nothing about the public surface: this is still allowed.
    await getDoc(doc(db, 'news', PUBLISHED_ID)).then((snapshot) => {
      expect(snapshot.exists()).toBe(true);
    });
  });

  it('may not approve, publish or edit an item', async () => {
    const db = environment().authenticatedContext(USER_UID, READER_CLAIMS).firestore();

    await expectPermissionDenied(
      updateDoc(doc(db, 'news', PUBLISHED_ID), { summary: 'self-published by a reader' }),
    );
    await expectPermissionDenied(updateDoc(doc(db, 'news', PENDING_ID), { status: 'approved' }));
    await expectPermissionDenied(
      updateDoc(doc(db, 'news', PENDING_ID), { status: 'published', slug: 'reader-slug' }),
    );
  });

  it('may not write a review event or manage sources', async () => {
    const db = environment().authenticatedContext(USER_UID, READER_CLAIMS).firestore();

    await expectPermissionDenied(
      setDoc(
        doc(db, 'reviewEvents', 'event-forged-1'),
        reviewEventFixture({
          id: 'event-forged-1',
          actorUid: USER_UID,
          actorEmail: USER_EMAIL,
        }),
      ),
    );
    await expectPermissionDenied(updateDoc(doc(db, 'sources', SOURCE_ON_ID), { enabled: false }));
  });

  it('is denied even when the claim is present but not the boolean true', async () => {
    // A string "true", a numeric 1 and an explicit false all fail the `== true` test:
    // the claim is a boolean by contract (packages/shared: AdminClaims).
    for (const claim of ['true', 1, false] as const) {
      const db = environment().authenticatedContext(USER_UID, { admin: claim }).firestore();
      await expectPermissionDenied(getDoc(doc(db, 'news', PENDING_ID)));
    }
  });
});

describe('an administrator', () => {
  it('reads drafts and review history', async () => {
    const db = environment().authenticatedContext(ADMIN_UID, ADMIN_CLAIMS).firestore();

    await getDoc(doc(db, 'news', PENDING_ID)).then((snapshot) => {
      expect(snapshot.exists()).toBe(true);
    });
    await getDocs(query(collection(db, 'news'))).then((snapshot) => {
      expect(snapshot.size).toBe(3);
    });
    await getDocs(query(collection(db, 'reviewEvents'))).then((snapshot) => {
      expect(snapshot.size).toBe(1);
    });
    await getDoc(doc(db, 'sources', SOURCE_OFF_ID)).then((snapshot) => {
      expect(snapshot.exists()).toBe(true);
    });
  });

  it('publishes an approved item by adding the slug', async () => {
    const db = environment().authenticatedContext(ADMIN_UID, ADMIN_CLAIMS).firestore();

    await updateDoc(doc(db, 'news', APPROVED_ID), {
      status: 'published',
      slug: 'astro-7-5-runtime',
      reviewedBy: ADMIN_UID,
      reviewedAt: '2026-12-10T09:00:00Z',
    }).then(async () => {
      const snapshot = await getDoc(doc(db, 'news', APPROVED_ID));
      expect(snapshot.data()?.status).toBe('published');
    });
  });

  it('may not publish without a slug (invariant 3)', async () => {
    const db = environment().authenticatedContext(ADMIN_UID, ADMIN_CLAIMS).firestore();

    await expectPermissionDenied(updateDoc(doc(db, 'news', APPROVED_ID), { status: 'published' }));
    await expectPermissionDenied(
      updateDoc(doc(db, 'news', APPROVED_ID), { status: 'published', slug: '' }),
    );
  });

  it('may not rewrite the dedupe key (invariant 1)', async () => {
    const db = environment().authenticatedContext(ADMIN_UID, ADMIN_CLAIMS).firestore();

    await expectPermissionDenied(
      updateDoc(doc(db, 'news', PENDING_ID), { canonicalUrl: 'https://example.test/other' }),
    );
    await expectPermissionDenied(
      updateDoc(doc(db, 'news', PENDING_ID), { fingerprint: 'e'.repeat(64) }),
    );
    // Editing what the editor owns stays allowed.
    await updateDoc(doc(db, 'news', PENDING_ID), {
      summary: 'Editor-written summary.',
      category: 'backend',
    });
  });

  it('may not attribute a review to another administrator', async () => {
    const db = environment().authenticatedContext(ADMIN_UID, ADMIN_CLAIMS).firestore();

    await expectPermissionDenied(
      updateDoc(doc(db, 'news', PENDING_ID), { reviewedBy: OTHER_ADMIN_UID }),
    );
  });

  it('creates new items as pending_review only, with an id that matches the document', async () => {
    const db = environment().authenticatedContext(ADMIN_UID, ADMIN_CLAIMS).firestore();

    await setDoc(
      doc(db, 'news', 'news-from-dashboard-1'),
      newsItemFixture({ id: 'news-from-dashboard-1' }),
    ).then(async () => {
      const snapshot = await getDoc(doc(db, 'news', 'news-from-dashboard-1'));
      expect(snapshot.data()?.status).toBe('pending_review');
    });

    // A client may not create an item that is already published (invariant 2), and may
    // not create a document whose id field disagrees with its path.
    await expectPermissionDenied(
      setDoc(
        doc(db, 'news', 'news-direct-publish-1'),
        newsItemFixture({ id: 'news-direct-publish-1', status: 'published', slug: 'direct' }),
      ),
    );
    await expectPermissionDenied(
      setDoc(doc(db, 'news', 'news-mismatched-1'), newsItemFixture({ id: 'some-other-id' })),
    );
  });

  it('may not delete an item or its review history', async () => {
    const db = environment().authenticatedContext(ADMIN_UID, ADMIN_CLAIMS).firestore();

    await expectPermissionDenied(deleteDoc(doc(db, 'news', PENDING_ID)));
    await expectPermissionDenied(deleteDoc(doc(db, 'reviewEvents', EVENT_ID)));
    // The item is still there after the denial.
    await getDoc(doc(db, 'news', PENDING_ID)).then((snapshot) => {
      expect(snapshot.exists()).toBe(true);
    });
  });
});

describe('reviewEvents are append-only (invariant 4)', () => {
  it('lets an administrator append an event about their own action', async () => {
    const db = environment().authenticatedContext(ADMIN_UID, ADMIN_CLAIMS).firestore();

    await setDoc(
      doc(db, 'reviewEvents', 'event-0002'),
      reviewEventFixture({ id: 'event-0002', newsItemId: PENDING_ID, action: 'publish' }),
    ).then(async () => {
      const snapshot = await getDoc(doc(db, 'reviewEvents', 'event-0002'));
      expect(snapshot.data()?.action).toBe('publish');
    });
  });

  it('rejects an event attributed to another administrator', async () => {
    const db = environment().authenticatedContext(ADMIN_UID, ADMIN_CLAIMS).firestore();

    await expectPermissionDenied(
      setDoc(
        doc(db, 'reviewEvents', 'event-forged-2'),
        reviewEventFixture({ id: 'event-forged-2', actorUid: OTHER_ADMIN_UID }),
      ),
    );
    await expectPermissionDenied(
      setDoc(
        doc(db, 'reviewEvents', 'event-forged-3'),
        reviewEventFixture({ id: 'event-forged-3', actorEmail: OTHER_ADMIN_EMAIL }),
      ),
    );
  });

  it('rejects an unknown action and a mismatched document id', async () => {
    const db = environment().authenticatedContext(ADMIN_UID, ADMIN_CLAIMS).firestore();

    await expectPermissionDenied(
      setDoc(doc(db, 'reviewEvents', 'event-bad-action'), {
        ...reviewEventFixture({ id: 'event-bad-action' }),
        action: 'archive',
      }),
    );
    await expectPermissionDenied(
      setDoc(doc(db, 'reviewEvents', 'event-wrong-id'), reviewEventFixture({ id: 'event-other' })),
    );
  });

  it('rejects any update or delete afterwards', async () => {
    const db = environment().authenticatedContext(ADMIN_UID, ADMIN_CLAIMS).firestore();

    await expectPermissionDenied(
      updateDoc(doc(db, 'reviewEvents', EVENT_ID), { note: 'rewritten' }),
    );
    await expectPermissionDenied(deleteDoc(doc(db, 'reviewEvents', EVENT_ID)));
    await getDoc(doc(db, 'reviewEvents', EVENT_ID)).then((snapshot) => {
      expect(snapshot.data()?.note).toBeUndefined();
    });
  });
});

describe('sources', () => {
  it('are managed by administrators, with an http(s) feed url', async () => {
    const db = environment().authenticatedContext(ADMIN_UID, ADMIN_CLAIMS).firestore();

    await setDoc(
      doc(db, 'sources', 'src-new'),
      sourceFixture({ id: 'src-new', name: 'New Feed', feedUrl: 'https://example.test/new.xml' }),
    ).then(async () => {
      const snapshot = await getDoc(doc(db, 'sources', 'src-new'));
      expect(snapshot.data()?.name).toBe('New Feed');
    });

    // Not built through sourceFixture: newsSourceSchema rejects this url, so the object
    // below is what a compromised client would send, not something the contract allows.
    // The rule is the second line of defence for the same requirement (docs/ARCHITECTURE.md §5).
    await expectPermissionDenied(
      setDoc(doc(db, 'sources', 'src-bad-url'), {
        id: 'src-bad-url',
        name: 'Bad Feed',
        feedUrl: 'javascript:alert(1)',
        enabled: true,
        categories: ['frontend'],
      }),
    );
    await updateDoc(doc(db, 'sources', SOURCE_ON_ID), { enabled: false }).then(async () => {
      const snapshot = await getDoc(doc(db, 'sources', SOURCE_ON_ID));
      expect(snapshot.data()?.enabled).toBe(false);
    });
    await expectPermissionDenied(deleteDoc(doc(db, 'sources', SOURCE_ON_ID)));
  });
});

describe('the default posture', () => {
  it('denies a collection the rules know nothing about, even to an administrator', async () => {
    const db = environment().authenticatedContext(ADMIN_UID, ADMIN_CLAIMS).firestore();

    await expectPermissionDenied(getDoc(doc(db, 'unrelated', 'doc-1')));
    await expectPermissionDenied(setDoc(doc(db, 'unrelated', 'doc-2'), { note: 'added' }));
  });
});
