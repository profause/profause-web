import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { expectDenied, startTestEnvironment } from './test-environment';

/**
 * storage.rules — P4R-02 (ADR-006: no authentication).
 *
 * The cover of a news item is public, because the published page serves it. Nothing in
 * the bucket is writable by a client: the upload happens through `tools/editorial cover`
 * with the Admin SDK, which is why the fixture below is seeded with the rules disabled
 * instead of uploading as an administrator. The content-type and size limits that used to
 * be asserted here moved with the write path (P4R-03), and are asserted there.
 *
 * Run with:
 *   npx firebase emulators:exec --only firestore,storage 'npm -w apps/functions run test:rules'
 */

const COVER_PATH = 'news/covers/news-0001/cover.png';
const OTHER_PATH = 'news/other/cover.png';
const PRIVATE_PATH = 'private/secret.png';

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

beforeAll(async () => {
  testEnv = await startTestEnvironment({ storage: true });
});

afterAll(async () => {
  await testEnv?.cleanup();
});

beforeEach(async () => {
  await environment().clearStorage();
  // Seeded as the Admin SDK would: rules disabled, no credential minted.
  await environment().withSecurityRulesDisabled(async (context) => {
    const storage = context.storage();
    await storage.ref(COVER_PATH).put(IMAGE_BYTES, { contentType: 'image/png' });
    await storage.ref(PRIVATE_PATH).put(IMAGE_BYTES, { contentType: 'image/png' });
  });
});

describe('an anonymous client', () => {
  it('reads a cover under news/covers', async () => {
    const storage = environment().unauthenticatedContext().storage();

    const url = await storage.ref(COVER_PATH).getDownloadURL();

    expect(decodeURIComponent(url)).toContain('news/covers/news-0001/cover.png');
  });

  it('may not upload, overwrite or delete a cover', async () => {
    const storage = environment().unauthenticatedContext().storage();

    await expectStorageDenied(
      storage.ref(COVER_PATH).put(IMAGE_BYTES, { contentType: 'image/png' }),
    );
    await expectStorageDenied(
      storage.ref('news/covers/news-0002/cover.png').put(IMAGE_BYTES, { contentType: 'image/png' }),
    );
    await expectStorageDenied(storage.ref(COVER_PATH).delete());

    // The denial left the object alone: it is still there and still readable.
    const url = await storage.ref(COVER_PATH).getDownloadURL();
    expect(decodeURIComponent(url)).toContain('news/covers/news-0001/cover.png');
  });

  it('may not write outside the cover layout', async () => {
    const storage = environment().unauthenticatedContext().storage();

    await expectStorageDenied(
      storage.ref(OTHER_PATH).put(IMAGE_BYTES, { contentType: 'image/png' }),
    );
    await expectStorageDenied(
      storage.ref(PRIVATE_PATH).put(IMAGE_BYTES, { contentType: 'image/png' }),
    );
  });

  it('may not read outside the cover layout', async () => {
    const storage = environment().unauthenticatedContext().storage();

    await expectDenied(storage.ref(PRIVATE_PATH).getDownloadURL());
  });
});

describe('a token grants nothing: authorization was removed, not disabled', () => {
  it('is denied every write, even with a leftover administrator claim', async () => {
    const storage = environment().authenticatedContext('uid-admin-0001', { admin: true }).storage();

    await expectStorageDenied(
      storage.ref(COVER_PATH).put(IMAGE_BYTES, { contentType: 'image/png' }),
    );
    await expectStorageDenied(storage.ref(COVER_PATH).delete());
    // ... while the public read is still the public read.
    const url = await storage.ref(COVER_PATH).getDownloadURL();
    expect(decodeURIComponent(url)).toContain('news/covers/news-0001/cover.png');
  });
});
