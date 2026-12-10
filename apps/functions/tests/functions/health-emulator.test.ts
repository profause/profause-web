import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';

/**
 * The Functions-emulator suite: the bundle this repository would deploy, served by the
 * emulator and called over HTTP. It answers the one question the unit tests cannot — does
 * `lib/index.js` load and respond in a Functions runtime — which in Phase 4 is where the
 * missing Admin SDK initialisation showed up as `app/no-app`.
 *
 * There is no authentication left to exercise (ADR-006), so the suite drives `health`, the
 * only function exported from `src/index.ts`. Phase 5 adds the ingestion functions and their
 * rows here.
 *
 * **Build before the emulator starts.** The emulator loads a function's bundle at that
 * instance's *first invocation*, not when it boots, and never reloads it; a build that runs
 * inside `emulators:exec` therefore rewrites the directory under code nobody is running, so
 * the run can read a stale bundle (F17 in docs/BACKLOG.md). The script below deliberately
 * does not build, and this guard fails with the command to run instead of reporting a
 * mystery.
 *
 *   npm -w apps/functions run build
 *   npx firebase emulators:exec --only functions --project demo-profause-web \
 *     'npm -w apps/functions run test:functions'
 */

if (!existsSync(new URL('../../lib/index.js', import.meta.url))) {
  throw new Error(
    'apps/functions/lib/index.js is missing: run `npm -w apps/functions run build` BEFORE ' +
      '`npx firebase emulators:exec`, because a Functions instance loads its bundle at its ' +
      'first invocation and a build inside emulators:exec leaves it serving the stale one ' +
      '(F17).',
  );
}

const PROJECT_ID = 'demo-profause-web';
/** Deployment region of every function in this codebase (src/health.ts). */
const REGION = 'europe-west1';
const FUNCTIONS_ORIGIN = process.env.FUNCTIONS_EMULATOR_ORIGIN ?? 'http://127.0.0.1:5001';
const HEALTH_URL = `${FUNCTIONS_ORIGIN}/${PROJECT_ID}/${REGION}/health`;

describe('the deployed bundle under the Functions emulator', () => {
  it('serves health with a 200 and identifies itself', async () => {
    const response = await fetch(HEALTH_URL);
    const body: unknown = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ ok: true, service: 'profause-web-functions' });
    expect(body).toHaveProperty('time');
  });

  it('refuses a method the handler does not implement', async () => {
    const response = await fetch(HEALTH_URL, { method: 'POST' });

    expect(response.status).toBe(405);
    await expect(response.json()).resolves.toEqual({
      ok: false,
      error: 'method_not_allowed',
    });
  });

  it('serves nothing else: the recovery callable is gone', async () => {
    // ADR-006 removed it, and a deployed route that still answered would be the removal
    // being true in source only. A 404 from the emulator is the evidence.
    const response = await fetch(
      `${FUNCTIONS_ORIGIN}/${PROJECT_ID}/${REGION}/bootstrapAdminClaim`,
      { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' },
    );

    expect(response.status).toBe(404);
  });
});
