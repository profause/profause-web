import { defineConfig } from 'vitest/config';

/**
 * Suites that talk to the Auth emulator, run through `emulators:exec`:
 *
 *   firebase emulators:exec --only auth --project demo-profause-web \
 *     'npm -w apps/functions run test:auth'
 *
 * `tests/functions/**` needs the Functions emulator as well and lives in
 * `vitest.functions.config.ts`, so this config excludes it instead of silently starting
 * cases that would fail for lack of a served function.
 */
export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    exclude: ['tests/functions/**'],
    environment: 'node',
    hookTimeout: 60_000,
    testTimeout: 30_000,
    fileParallelism: false,
  },
});
