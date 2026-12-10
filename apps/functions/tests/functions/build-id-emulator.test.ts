import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * The served bundle identifies itself (F17).
 *
 * A Functions instance loads its bundle at its **first invocation** and never reloads it.
 * `apps/functions`' `test:functions` script used to run the build *inside* `emulators:exec`,
 * so the suite could assert against `lib/` that was written after the instance had already
 * loaded the previous bundle: a green run described code nobody had edited, and the first
 * reading of an `app/no-app` probe was wrong because of exactly that.
 *
 * `scripts/build.mjs` hashes `src/**` and `package.json` into a build id, embeds it in
 * `lib/index.js`, and writes the same id to `lib/build-id.json`. `health` answers with the
 * id it was loaded with, so comparing the two separates "the emulator is serving this tree"
 * from "the emulator is serving an earlier build". The build is a step of the command, not
 * of this suite: `npm -w apps/functions run test:emulators` builds first, then starts the
 * emulator.
 *
 * Run with (the build must finish before the emulator starts):
 *   npm -w apps/functions run test:emulators
 * or, by hand:
 *   npm -w apps/functions run build && \
 *     npx firebase emulators:exec --only functions --project demo-profause-web \
 *       'npm -w apps/functions run test:functions'
 */

const FUNCTIONS_ORIGIN = process.env.FUNCTIONS_EMULATOR_ORIGIN ?? 'http://127.0.0.1:5001';
const PROJECT_ID = 'demo-profause-web';
/** Deployment region of every function in this codebase (src/health.ts). */
const REGION = 'europe-west1';
const HEALTH_URL = `${FUNCTIONS_ORIGIN}/${PROJECT_ID}/${REGION}/health`;
const BUILD_ID_FILE = new URL('../../lib/build-id.json', import.meta.url);

interface HealthBody {
  buildId?: unknown;
}

interface BuildIdFile {
  buildId?: unknown;
  bundleBytes?: unknown;
}

const STALENESS_HINT =
  "The served bundle is stale: a Functions instance loads its bundle at that instance's " +
  'first invocation and never reloads it, so a build after that point rewrites `lib/` under ' +
  'code nobody is running and this suite would describe code nobody edited. Build before ' +
  'starting the emulator and restart it — `npm -w apps/functions run test:emulators` does ' +
  'both in that order.';

describe('the served bundle identifies itself (F17)', () => {
  it('serves the build that is on disk', async () => {
    const onDisk = JSON.parse(readFileSync(BUILD_ID_FILE, 'utf8')) as BuildIdFile;
    expect(
      typeof onDisk.buildId,
      'apps/functions/lib/build-id.json has no buildId; run `npm -w apps/functions run build`',
    ).toBe('string');

    const response = await fetch(HEALTH_URL);
    expect(response.status).toBe(200);
    const body = (await response.json()) as HealthBody;

    expect(
      body.buildId,
      `the Functions emulator is serving build ${String(body.buildId)} but ` +
        `apps/functions/lib is build ${String(onDisk.buildId)}. ${STALENESS_HINT}`,
    ).toBe(onDisk.buildId);
  });
});
