import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { expectDenied, startTestEnvironment } from '../rules/test-environment';
import { ADMIN_CLAIMS, READER_CLAIMS, USER_UID, ADMIN_UID } from '../rules/fixtures';

/**
 * storage.rules — P4-05.
 *
 * Covers, in order: an unauthenticated upload, a signed-in non-admin upload, the
 * content-type rule, the 5 MB rule, the path rule, and public read. As in the Firestore
 * suite, every denial asserts `storage/unauthorized` and is paired with a same-shaped
 * upload that a valid administrator makes successfully.
 *
 * Run with:
 *   firebase emulators:exec --only firestore,storage 'npm -w apps/web run test:rules'
 */

const COVER_PATH = 'news/covers/news-0001/cover.png';
const OTHER_PATH = 'news/other/cover.png';

let testEnv: RulesTestEnvironment | undefined;

function environment(): RulesTestEnvironment {
  if (testEnv === undefined) {
    throw new Error('the emulator test environment was not started');
  }
  return testEnv;
}

async function expectStorageDenied(request: PromiseLike<unknown>): Promise<void> {
  const error = await expectDenied(request);
  const code = (error as { code?: unknown }).code;
  expect(code, `expected storage/unauthorized, got ${String(code)}`).toBe('storage/unauthorized');
}

const IMAGE_BYTES = new Uint8Array(1024);
const TOO_LARGE_BYTES = new Uint8Array(5 * 1024 * 1024 + 1);

beforeAll(async () => {
  testEnv = await startTestEnvironment({ storage: true });
});

afterAll(async () => {
  await testEnv?.cleanup();
});

beforeEach(async () => {
  await environment().clearStorage();
});

describe('an unauthenticated client', () => {
  it('may not upload a cover', async () => {
    const storage = environment().unauthenticatedContext().storage();

    await expectStorageDenied(
      storage.ref(COVER_PATH).put(IMAGE_BYTES, { contentType: 'image/png' }),
    );
  });

  it('may read a cover that an administrator uploaded', async () => {
    const adminStorage = environment().authenticatedContext(ADMIN_UID, ADMIN_CLAIMS).storage();
    await adminStorage.ref(COVER_PATH).put(IMAGE_BYTES, { contentType: 'image/png' });

    const publicStorage = environment().unauthenticatedContext().storage();
    const url = await publicStorage.ref(COVER_PATH).getDownloadURL();

    expect(decodeURIComponent(url)).toContain('news/covers/news-0001/cover.png');
  });
});

describe('a signed-in user without the admin claim', () => {
  it('may not upload, update or delete a cover', async () => {
    const storage = environment().authenticatedContext(USER_UID, READER_CLAIMS).storage();

    await expectStorageDenied(
      storage.ref(COVER_PATH).put(IMAGE_BYTES, { contentType: 'image/png' }),
    );
    await expectStorageDenied(
      storage.ref(COVER_PATH).put(new Uint8Array(10), { contentType: 'image/png' }),
    );
    await expectStorageDenied(storage.ref(COVER_PATH).delete());
  });
});

describe('an administrator', () => {
  it('uploads an image within the limits', async () => {
    const storage = environment().authenticatedContext(ADMIN_UID, ADMIN_CLAIMS).storage();

    const result = await storage.ref(COVER_PATH).put(IMAGE_BYTES, { contentType: 'image/png' });
    const metadata = await result;

    expect(metadata.metadata['contentType']).toBe('image/png');
    expect(Number(metadata.metadata['size'])).toBe(1024);
  });

  it('may not upload a non-image content type, and may upload any image/* type', async () => {
    const storage = environment().authenticatedContext(ADMIN_UID, ADMIN_CLAIMS).storage();

    await expectStorageDenied(
      storage.ref('news/covers/news-0001/cover.html').put(new Uint8Array(64), {
        contentType: 'text/html',
      }),
    );
    await expectStorageDenied(
      storage.ref('news/covers/news-0001/cover.pdf').put(new Uint8Array(64), {
        contentType: 'application/pdf',
      }),
    );

    // Positive control: the same upload with an image type succeeds. `image/*` includes
    // `image/svg+xml`, which is bounded in docs/FIREBASE.md §3 rather than special-cased.
    const uploaded = await storage
      .ref('news/covers/news-0001/cover.jpg')
      .put(new Uint8Array(64), { contentType: 'image/jpeg' });
    expect(uploaded.metadata['contentType']).toBe('image/jpeg');
  });

  it('may not upload more than 5 MB', async () => {
    const storage = environment().authenticatedContext(ADMIN_UID, ADMIN_CLAIMS).storage();

    await expectStorageDenied(
      storage.ref(COVER_PATH).put(TOO_LARGE_BYTES, { contentType: 'image/png' }),
    );
  });

  it('may not write outside the cover layout', async () => {
    const storage = environment().authenticatedContext(ADMIN_UID, ADMIN_CLAIMS).storage();

    await expectStorageDenied(
      storage.ref(OTHER_PATH).put(IMAGE_BYTES, { contentType: 'image/png' }),
    );
    await expectStorageDenied(
      storage.ref('private/secret.png').put(IMAGE_BYTES, { contentType: 'image/png' }),
    );
    // Reading there is denied too, so a stray object cannot be served.
    await expectDenied(storage.ref('private/secret.png').getDownloadURL());
  });

  it('deletes a cover it uploaded', async () => {
    const storage = environment().authenticatedContext(ADMIN_UID, ADMIN_CLAIMS).storage();
    await storage.ref(COVER_PATH).put(IMAGE_BYTES, { contentType: 'image/png' });

    await storage.ref(COVER_PATH).delete();

    await expectDenied(storage.ref(COVER_PATH).getDownloadURL());
  });
});
