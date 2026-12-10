import { defineConfig } from 'vitest/config';

/**
 * The Functions-emulator suite: the built bundle, served by the Functions emulator and
 * called over HTTP. Needs the emulator built first — the emulator loads `lib/` at start-up,
 * so the build must happen before `emulators:exec`, not inside it (F17 in docs/BACKLOG.md):
 *
 *   npm -w apps/functions run build
 *   npx firebase emulators:exec --only functions --project demo-profause-web \
 *     'npm -w apps/functions run test:functions'
 *
 * `npm test` must not pick these files up: it has no emulator, and a suite that skips
 * silently when there is none proves nothing.
 */
export default defineConfig({
  test: {
    include: ['tests/functions/**/*.test.ts'],
    environment: 'node',
    fileParallelism: false,
    hookTimeout: 60_000,
    testTimeout: 30_000,
  },
});
