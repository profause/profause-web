import { defineConfig } from 'vitest/config';

/**
 * Suites that talk to a Firebase emulator, run through `emulators:exec`:
 *
 *   firebase emulators:exec --only auth 'npm -w apps/functions run test:auth'
 */
export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    hookTimeout: 60_000,
    testTimeout: 30_000,
    fileParallelism: false,
  },
});
