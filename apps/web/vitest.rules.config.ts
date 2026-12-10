import { defineConfig } from 'vitest/config';

/**
 * Security-rule tests (P4-04, P4-05). These need the Firebase emulator suite, so they
 * are a separate project from `vitest.config.ts` and never run as part of `npm test`:
 *
 *   firebase emulators:exec --only firestore,storage 'npm -w apps/web run test:rules'
 */
export default defineConfig({
  test: {
    include: ['tests/**/*.rules.test.ts'],
    environment: 'node',
    testTimeout: 20_000,
    hookTimeout: 60_000,
    // One file at a time: clearFirestore()/clearStorage() wipe shared emulator state,
    // so parallel files would clear each other's fixtures.
    fileParallelism: false,
  },
});
