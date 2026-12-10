import { defineConfig } from 'vitest/config';

/**
 * Unit tests only: no network, no emulator, no real project. The suites that need the
 * emulator live in `tests/` and have their own configs (`vitest.rules.config.ts`,
 * `vitest.functions.config.ts`), so `npm test` (and therefore `npm run verify`) never
 * depends on Java or a running emulator.
 */
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
});
