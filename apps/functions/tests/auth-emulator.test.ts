import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { deleteApp, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { applyAdminClaim, runCli } from '../src/auth/set-admin-claim.js';
import { decideBootstrapClaim } from '../src/auth/bootstrap-admin-claim.js';

/**
 * The admin claim path, proven against the Auth emulator with a token this test mints
 * (ADR-004). Not against the real project, and not with the Firebase CLI's credentials:
 * that account is the administrator, so a run that borrows its login proves only that
 * credential works, not that the admin-only path does.
 *
 * Run with:
 *   firebase emulators:exec --only auth 'npm -w apps/functions run test:auth'
 */

const EMULATOR_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const PROJECT_ID = 'demo-profause-web';
const ADMIN_EMAIL = 'owner@example.test';
const OTHER_EMAIL = 'someone-else@example.test';

if (EMULATOR_HOST === undefined) {
  throw new Error(
    'FIREBASE_AUTH_EMULATOR_HOST is not set. Run this suite through ' +
      "`firebase emulators:exec --only auth 'npm -w apps/functions run test:auth'`; " +
      'it must never touch the real project.',
  );
}

interface IdTokenPayload {
  sub?: string;
  user_id?: string;
  email?: string;
  email_verified?: boolean;
  admin?: unknown;
}

/** Signs in with a custom token the way a client would, and returns the ID token claims. */
async function mintIdToken(auth: Auth, uid: string): Promise<IdTokenPayload> {
  const customToken = await auth.createCustomToken(uid);
  const response = await fetch(
    `http://${EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=fake-api-key`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: customToken, returnSecureToken: true }),
    },
  );

  if (!response.ok) {
    throw new Error(`the Auth emulator refused the custom token: ${response.status}`);
  }

  const body = (await response.json()) as { idToken?: string };
  if (body.idToken === undefined) {
    throw new Error('the Auth emulator returned no idToken');
  }

  const payload = body.idToken.split('.')[1];
  if (payload === undefined) {
    throw new Error('the ID token is not a JWT');
  }

  return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as IdTokenPayload;
}

let app: App;
let auth: Auth;
let adminUid: string;
let otherUid: string;

beforeAll(async () => {
  // No credentials: the Admin SDK reads FIREBASE_AUTH_EMULATOR_HOST and talks to the
  // emulator, which is why it needs no service account.
  app = initializeApp({ projectId: PROJECT_ID }, 'auth-emulator-proof');
  auth = getAuth(app);

  adminUid = (await auth.createUser({ email: ADMIN_EMAIL, emailVerified: true })).uid;
  otherUid = (await auth.createUser({ email: OTHER_EMAIL, emailVerified: true })).uid;
});

afterAll(async () => {
  await auth.deleteUser(adminUid).catch(() => undefined);
  await auth.deleteUser(otherUid).catch(() => undefined);
  await deleteApp(app);
});

describe('the claim before anything is set', () => {
  it('mints a token with no admin claim, so the check below cannot pass by accident', async () => {
    const claims = await mintIdToken(auth, adminUid);

    expect(claims.email).toBe(ADMIN_EMAIL);
    expect(claims.admin).toBeUndefined();
  });
});

describe('set-admin-claim.ts against the emulator', () => {
  it('grants the claim to the named address and the minted token carries it', async () => {
    const result = await applyAdminClaim(auth, { email: ADMIN_EMAIL, admin: true });

    expect(result).toEqual({ uid: adminUid, email: ADMIN_EMAIL, admin: true, changed: true });

    const claims = await mintIdToken(auth, adminUid);
    expect(claims.admin).toBe(true);
    expect(claims.sub).toBe(adminUid);
    expect(claims.user_id).toBe(adminUid);
  });

  it('leaves every other account alone: the other user still has no claim', async () => {
    const claims = await mintIdToken(auth, otherUid);

    expect(claims.email).toBe(OTHER_EMAIL);
    expect(claims.admin).toBeUndefined();
  });

  it('removes the claim again, and the next token reflects it', async () => {
    const result = await applyAdminClaim(auth, { email: ADMIN_EMAIL, admin: false });

    expect(result.admin).toBe(false);
    expect((await mintIdToken(auth, adminUid)).admin).toBeUndefined();
  });

  it('refuses an address with no account', async () => {
    await expect(
      applyAdminClaim(auth, { email: 'nobody@example.test', admin: true }),
    ).rejects.toThrow(/no user record/i);
  });
});

describe('the script as documented, end to end', () => {
  it('grants the claim to the address on its command line and to no other account', async () => {
    const lines: string[] = [];

    const code = await runCli(['--email', OTHER_EMAIL, '--project', PROJECT_ID], {
      env: { ...process.env, FIREBASE_AUTH_EMULATOR_HOST: EMULATOR_HOST },
      write: (line) => lines.push(line),
    });

    expect(code).toBe(0);
    expect(lines[0]).toContain(OTHER_EMAIL);
    expect(lines[1]).toContain('admin=true');

    expect((await mintIdToken(auth, otherUid)).admin).toBe(true);
    // The account that was not named is untouched, and stays untouched below.
    expect((await mintIdToken(auth, adminUid)).admin).toBeUndefined();

    // Put the emulator back the way the earlier tests left it.
    await applyAdminClaim(auth, { email: OTHER_EMAIL, admin: false });
  });
});

describe('the recovery allow-list, driven by a real token payload', () => {
  it('grants the recovery path only to the listed, verified address', async () => {
    const adminClaims = await mintIdToken(auth, adminUid);
    const otherClaims = await mintIdToken(auth, otherUid);

    expect(
      decideBootstrapClaim({
        signedIn: true,
        email: adminClaims.email,
        emailVerified: adminClaims.email_verified === true,
        allowList: [ADMIN_EMAIL],
      }),
    ).toEqual({ grant: true, email: ADMIN_EMAIL });

    expect(
      decideBootstrapClaim({
        signedIn: true,
        email: otherClaims.email,
        emailVerified: otherClaims.email_verified === true,
        allowList: [ADMIN_EMAIL],
      }),
    ).toEqual({ grant: false, reason: 'not-listed' });

    expect(
      decideBootstrapClaim({
        signedIn: true,
        email: adminClaims.email,
        emailVerified: adminClaims.email_verified === true,
        allowList: [],
      }),
    ).toEqual({ grant: false, reason: 'allow-list-empty' });
  });
});
