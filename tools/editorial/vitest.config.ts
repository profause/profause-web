import { defineConfig } from 'vitest/config';

/**
 * The editorless suite: pure functions only (operator parsing, the environment guard, the
 * transition table, the ReviewEvent builder, cover validation). No emulator, no network,
 * no Admin SDK — so `npm test` stays hermetic and the emulator suite is the only thing
 * that needs `firebase emulators:exec`.
 *
 * A test that needs Firestore belongs in `tests/emulator/**` and runs under
 * `vitest.emulator.config.ts`; this config excludes that directory on purpose, so a suite
 * that silently skips when no emulator is present cannot pass here.
 */
export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    exclude: ['tests/emulator/**'],
    environment: 'node',
  },
});
