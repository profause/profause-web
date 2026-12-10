import { defineConfig } from 'vitest/config';

/**
 * The emulator suite: the transition table, the scripted review run, the index-vs-query
 * table and the cover writer, against the Firestore and Storage emulators.
 *
 * It never runs under `npm test`. `tests/emulator/global-setup.ts` refuses, by name and
 * before any test is collected, unless both emulator hosts are set, no credential is in the
 * environment and both hosts are loopback — so the suite cannot silently reach a real
 * project, or reach the network at all.
 *
 * Build first (F17: the Functions emulator loads a bundle at its first invocation; the same
 * discipline keeps this suite measuring the tree it names), then:
 *
 *   firebase emulators:exec --only firestore,storage --project demo-profause-web \
 *     'npm -w tools/editorial run test:emulator'
 *
 * Ports are host-wide across every worktree on this machine, so a lane whose emulator is
 * already holding 8080/9199 will kill this run mid-boot: start it from a temporary
 * `--config` with alternate ports instead of borrowing the repository's.
 */
export default defineConfig({
  test: {
    include: ['tests/emulator/**/*.test.ts'],
    globalSetup: ['./tests/emulator/global-setup.ts'],
    environment: 'node',
    fileParallelism: false,
    // One emulator, one process per file: a second app in a process is refused by `admin.ts`.
    isolate: true,
    hookTimeout: 60_000,
    testTimeout: 30_000,
  },
});
