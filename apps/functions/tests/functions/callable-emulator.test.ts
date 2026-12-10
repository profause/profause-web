import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { deleteApp, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';

/**
 * The recovery callable as it is actually wired: `src/index.ts` exports it, the Functions
 * emulator serves the built bundle, and this suite calls it over HTTP with tokens minted
 * against the Auth emulator (ADR-004, ADR-003 2026-12-10 amendment).
 *
 * The unit suite in `src/auth/bootstrap-admin-claim.test.ts` proves the decision function.
 * This file proves the handler: a caller who is not on the allow-list is refused by the
 * deployed callable, and a listed caller gets `admin: true` in a *refreshed* token, which
 * is the only claim worth making about a custom claims grant.
 *
 * Run with:
 *   FUNCTIONS_ADMIN_EMAILS=recovery@example.test \
 *     firebase emulators:exec --only auth,functions --project demo-profause-web \
 *     'npm -w apps/functions run test:functions'
 */

const AUTH_EMULATOR_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const PROJECT_ID = 'demo-profause-web';
/** Deployment region of every function in this codebase (src/health.ts). */
const REGION = 'europe-west1';
const FUNCTIONS_ORIGIN = process.env.FUNCTIONS_EMULATOR_ORIGIN ?? 'http://127.0.0.1:5001';
const CALLABLE_URL = `${FUNCTIONS_ORIGIN}/${PROJECT_ID}/${REGION}/bootstrapAdminClaim`;
const HEALTH_URL = `${FUNCTIONS_ORIGIN}/${PROJECT_ID}/${REGION}/health`;
const OTHER_EMAIL = 'not-listed@example.test';

if (AUTH_EMULATOR_HOST === undefined) {
  throw new Error(
    'FIREBASE_AUTH_EMULATOR_HOST is not set. Run this suite through ' +
      '`firebase emulators:exec --only auth,functions --project demo-profause-web ' +
      "'npm -w apps/functions run test:functions'`; it must never touch the real project.",
  );
}

/**
 * The address the Functions runtime was started with. The test reads the same variable the
 * allow-list is built from instead of inventing one, so "listed" and "not listed" refer to
 * what the deployed handler actually sees. If the runtime did not receive it, the grant
 * case below fails rather than the two cases quietly agreeing with each other.
 */
const LISTED_EMAIL = (process.env.FUNCTIONS_ADMIN_EMAILS ?? '')
  .split(',')
  .map((email) => email.trim().toLowerCase())
  .find((email) => email.length > 0);

if (LISTED_EMAIL === undefined) {
  throw new Error(
    'FUNCTIONS_ADMIN_EMAILS is empty or unset, so the Functions runtime has no allow-list ' +
      'and every caller would be refused. Set it in the emulators:exec environment (the ' +
      'runtime inherits it) before running this suite.',
  );
}

interface TokenPair {
  idToken: string;
  refreshToken: string;
}

interface IdTokenPayload {
  sub?: string;
  user_id?: string;
  email?: string;
  email_verified?: boolean;
  admin?: unknown;
}

function decodePayload(idToken: string): IdTokenPayload {
  const payload = idToken.split('.')[1];
  if (payload === undefined) {
    throw new Error('the ID token is not a JWT');
  }

  return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as IdTokenPayload;
}

/** Signs in with a custom token the way a browser client would (Auth emulator REST API). */
async function signIn(auth: Auth, uid: string): Promise<TokenPair> {
  const customToken = await auth.createCustomToken(uid);
  const response = await fetch(
    `http://${AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=fake-api-key`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: customToken, returnSecureToken: true }),
    },
  );

  if (!response.ok) {
    throw new Error(`the Auth emulator refused the custom token: ${response.status}`);
  }

  const body = (await response.json()) as { idToken?: string; refreshToken?: string };
  if (body.idToken === undefined || body.refreshToken === undefined) {
    throw new Error('the Auth emulator returned no token pair');
  }

  return { idToken: body.idToken, refreshToken: body.refreshToken };
}

/** Exchanges a refresh token, which is what a client does after a claim changes. */
async function refresh(tokens: TokenPair): Promise<IdTokenPayload> {
  const response = await fetch(
    `http://${AUTH_EMULATOR_HOST}/securetoken.googleapis.com/v1/token?key=fake-api-key`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        grant_type: 'refresh_token',
        refresh_token: tokens.refreshToken,
      }),
    },
  );

  if (!response.ok) {
    throw new Error(`the Auth emulator refused the refresh: ${response.status}`);
  }

  const body = (await response.json()) as { id_token?: string };
  if (body.id_token === undefined) {
    throw new Error('the Auth emulator returned no refreshed idToken');
  }

  return decodePayload(body.id_token);
}

interface CallableResponse {
  status: number;
  body: { result?: unknown; error?: { status?: string; message?: string } };
}

/** Invokes the HTTPS callable exactly as the client SDK does: POST `{ data }`. */
async function invokeCallable(idToken?: string): Promise<CallableResponse> {
  const response = await fetch(CALLABLE_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(idToken === undefined ? {} : { authorization: `Bearer ${idToken}` }),
    },
    body: JSON.stringify({ data: {} }),
  });

  return { status: response.status, body: (await response.json()) as CallableResponse['body'] };
}

let app: App;
let auth: Auth;
let listedUid: string;
let otherUid: string;
let listedTokens: TokenPair;
let otherTokens: TokenPair;

beforeAll(async () => {
  // The Admin SDK talks to the emulator because FIREBASE_AUTH_EMULATOR_HOST is set, which
  // is also how the function itself reaches it — no service account anywhere.
  app = initializeApp({ projectId: PROJECT_ID }, 'callable-emulator-proof');
  auth = getAuth(app);

  listedUid = (await auth.createUser({ email: LISTED_EMAIL, emailVerified: true })).uid;
  otherUid = (await auth.createUser({ email: OTHER_EMAIL, emailVerified: true })).uid;
  listedTokens = await signIn(auth, listedUid);
  otherTokens = await signIn(auth, otherUid);

  // One readiness check for the whole suite: if the emulator is serving a stale build or
  // an empty bundle, every case below would fail for the wrong reason.
  const health = await fetch(HEALTH_URL).catch(() => undefined);
  if (health === undefined || health.status !== 200) {
    throw new Error(
      `the Functions emulator is not serving ${HEALTH_URL} (status ${health?.status ?? 'unreachable'}). ` +
        'Run the suite through `firebase emulators:exec --only auth,functions --project ' +
        "demo-profause-web 'npm -w apps/functions run test:functions'`, which builds first.",
    );
  }
});

afterAll(async () => {
  await auth.deleteUser(listedUid).catch(() => undefined);
  await auth.deleteUser(otherUid).catch(() => undefined);
  await deleteApp(app);
});

describe('the deployed callable', () => {
  it('serves the bundle exported by src/index.ts', async () => {
    const health = await fetch(HEALTH_URL);
    const body = (await health.json()) as { ok?: boolean; service?: string };

    expect(health.status).toBe(200);
    expect(body).toEqual(expect.objectContaining({ ok: true, service: 'profause-web-functions' }));
  });

  it('refuses an unauthenticated caller with UNAUTHENTICATED', async () => {
    // Without this case, a handler that threw before reading the token would look fine.
    const response = await invokeCallable();

    expect(response.status).toBe(401);
    expect(response.body.error?.status).toBe('UNAUTHENTICATED');
  });

  it('refuses a signed-in caller who is not on the allow-list', async () => {
    const before = await refresh(otherTokens);
    expect(before.admin).toBeUndefined();

    const response = await invokeCallable(otherTokens.idToken);

    expect(response.status).toBe(403);
    expect(response.body.error?.status).toBe('PERMISSION_DENIED');
    expect(response.body.error?.message).toContain('not-listed');

    // The refusal is a refusal of the claim, not just of the response: nothing was written.
    expect((await refresh(otherTokens)).admin).toBeUndefined();
    expect((await auth.getUser(otherUid)).customClaims?.['admin']).toBeUndefined();
  });

  it('grants the claim to the listed caller and a refreshed token carries admin: true', async () => {
    expect((await refresh(listedTokens)).admin).toBeUndefined();

    const response = await invokeCallable(listedTokens.idToken);

    expect(response.body.error).toBeUndefined();
    expect(response.status).toBe(200);
    expect(response.body.result).toEqual({ admin: true });

    const claims = await refresh(listedTokens);
    expect(claims.admin).toBe(true);
    expect(claims.sub).toBe(listedUid);
    expect(claims.email).toBe(LISTED_EMAIL);

    // Same fact from the other side of the emulator: the stored claim, not just the token.
    expect((await auth.getUser(listedUid)).customClaims?.['admin']).toBe(true);

    // And it is still scoped to the caller: the other account gained nothing.
    expect((await auth.getUser(otherUid)).customClaims?.['admin']).toBeUndefined();
  });
});
