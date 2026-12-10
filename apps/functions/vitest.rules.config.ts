import { defineConfig } from 'vitest/config';

/**
 * Security-rule tests — the suites that prove firestore.rules and storage.rules deny
 * what they must (docs/ARCHITECTURE.md §7).
 *
 * They need the Firebase emulator suite, so they are a separate project from
 * `vitest.config.ts` and never run as part of `npm test`: `npm run verify` must stay
 * runnable without Java or a running emulator, and a rule test that silently skips
 * when no emulator is up proves nothing.
 *
 *   npm -w apps/functions run build   # not needed for rules, only for the Functions suite
 *   npx firebase emulators:exec --only firestore,storage 'npm -w apps/functions run test:rules'
 *
 * The suites live here rather than in `apps/web` because ADR-006 removed the browser
 * Firebase SDK from that workspace: rules tests drive Firestore through the JS client,
 * and `apps/web` no longer resolves one.
 */
export default defineConfig({
  test: {
    include: ['tests/rules/**/*.test.ts'],
    environment: 'node',
    testTimeout: 20_000,
    hookTimeout: 60_000,
    // One file at a time: clearFirestore()/clearStorage() wipe shared emulator state,
    // so parallel files would clear each other's fixtures.
    fileParallelism: false,
  },
});
