import { defineConfig } from 'vitest/config';

/**
 * The Functions-emulator suite: the deployed callable, called over HTTP with tokens minted
 * against the Auth emulator. Needs both emulators, which is why it has its own config —
 * `vitest.emulator.config.ts` (auth only) must not pick these files up.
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
