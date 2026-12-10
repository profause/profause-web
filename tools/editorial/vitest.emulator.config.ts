import { defineConfig } from 'vitest/config';

/**
 * The emulator suite: the scripted review run and the index-vs-query table, against the
 * Firestore and Storage emulators. It never runs under `npm test`, and it must be started
 * by `firebase emulators:exec --only firestore,storage`, which exports
 * FIRESTORE_EMULATOR_HOST and FIREBASE_STORAGE_EMULATOR_HOST (see
 * `tests/emulator/https-guard.ts`: a run without them refuses by name instead of failing
 * with an SDK connection error).
 *
 *   firebase emulators:exec --only firestore,storage --project demo-profause-web \
 *     'npm -w tools/editorial run test:emulator'
 */
export default defineConfig({
  test: {
    include: ['tests/emulator/**/*.test.ts'],
    environment: 'node',
    fileParallelism: false,
    hookTimeout: 60_000,
    testTimeout: 30_000,
  },
});
