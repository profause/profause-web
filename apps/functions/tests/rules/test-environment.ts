import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';

/**
 * Emulator harness for the security-rule tests (P4R-02).
 *
 * These tests only ever run inside `npx firebase emulators:exec`, never against the real
 * project and never as part of `npm test` (which has no emulator). The rules under test
 * are read from the repository files, so a test cannot pass against a copy that has
 * drifted from what would be deployed.
 */

/** apps/functions/tests/rules/ -> repository root. */
const REPO_ROOT = new URL('../../../../', import.meta.url);

export function readRules(fileName: 'firestore.rules' | 'storage.rules'): string {
  return readFileSync(fileURLToPath(new URL(fileName, REPO_ROOT)), 'utf8');
}

/**
 * A demo project id, not the real one: the emulators refuse nothing when a project id
 * starts with `demo-`, and nothing here can accidentally address production.
 */
export const TEST_PROJECT_ID = 'demo-profause-web';

export interface TestEnvironmentOptions {
  firestore?: boolean;
  storage?: boolean;
}

export async function startTestEnvironment(
  options: TestEnvironmentOptions,
): Promise<RulesTestEnvironment> {
  const { firestore, storage } = options;

  // The emulator hosts are discovered from FIRESTORE_EMULATOR_HOST and
  // FIREBASE_STORAGE_EMULATOR_HOST, which `npx firebase emulators:exec` exports for us.
  return initializeTestEnvironment({
    projectId: TEST_PROJECT_ID,
    ...(firestore === true ? { firestore: { rules: readRules('firestore.rules') } } : {}),
    ...(storage === true ? { storage: { rules: readRules('storage.rules') } } : {}),
  });
}

/**
 * The failure a denied request throws, so a test can assert *why* a request was
 * denied and not merely that something went wrong. A denial that arrives as a
 * network error, a missing document or an emulator misconfiguration is a broken
 * test, not proof that the rule works.
 */
export async function expectDenied(request: PromiseLike<unknown>): Promise<unknown> {
  try {
    await request;
  } catch (error) {
    return error;
  }

  throw new Error('Expected the request to be denied, but it succeeded.');
}
