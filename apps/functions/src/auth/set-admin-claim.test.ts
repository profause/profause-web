import { describe, expect, it } from 'vitest';
import type { Auth } from 'firebase-admin/auth';
import {
  ClaimScriptError,
  applyAdminClaim,
  mergeAdminClaim,
  parseCliArgs,
  runCli,
  USAGE,
} from './set-admin-claim.js';

/**
 * The claim script is the documented admin path (ADR-004). Its failure modes matter more
 * than its success path: a run that grants the wrong account, or that silently does
 * nothing, is worse than a run that refuses.
 */

describe('parseCliArgs', () => {
  it('takes the address and project as parameters, defaulting to granting', () => {
    expect(
      parseCliArgs(['--email', 'Admin@Example.Test', '--project', 'profause-web'], {}),
    ).toEqual({ email: 'admin@example.test', admin: true, projectId: 'profause-web' });
  });

  it('accepts --flag=value and --admin=false', () => {
    expect(
      parseCliArgs(['--email=admin@example.test', '--project=demo-1', '--admin=false'], {}),
    ).toEqual({
      email: 'admin@example.test',
      admin: false,
      projectId: 'demo-1',
    });
  });

  it('falls back to FIREBASE_PROJECT_ID for the project', () => {
    expect(
      parseCliArgs(['--email', 'admin@example.test'], { FIREBASE_PROJECT_ID: 'p-1' }).projectId,
    ).toBe('p-1');
  });

  it('refuses to run without an address', () => {
    expect(() => parseCliArgs(['--project', 'p-1'], {})).toThrow(/--email is required/);
    expect(() => parseCliArgs(['--email', '', '--project', 'p-1'], {})).toThrow(
      /--email is required/,
    );
  });

  it('refuses an address that is not one, and an unknown flag', () => {
    expect(() => parseCliArgs(['--email', 'not-an-address', '--project', 'p-1'], {})).toThrow(
      /is not an email address/,
    );
    expect(() => parseCliArgs(['--email', 'a@b.test', '--project', 'p-1', '--force'], {})).toThrow(
      /Unknown argument "--force"/,
    );
  });

  it('refuses when the project is unknown: it will not guess which project to touch', () => {
    expect(() => parseCliArgs(['--email', 'a@b.test'], {})).toThrow(/--project is required/);
  });

  it('refuses a flag whose value is missing', () => {
    expect(() => parseCliArgs(['--email'], {})).toThrow(/--email needs a value/);
  });
});

describe('mergeAdminClaim', () => {
  it('adds the claim and preserves every other claim', () => {
    expect(mergeAdminClaim({ editor: true, level: 2 }, true)).toEqual({
      editor: true,
      level: 2,
      admin: true,
    });
  });

  it('removes only the admin claim', () => {
    expect(mergeAdminClaim({ admin: true, editor: true }, false)).toEqual({ editor: true });
  });

  it('handles an account with no claims at all', () => {
    expect(mergeAdminClaim(undefined, true)).toEqual({ admin: true });
    expect(mergeAdminClaim(undefined, false)).toEqual({});
  });
});

interface FakeUser {
  uid: string;
  email: string;
  customClaims?: Record<string, unknown>;
}

/** A structural stand-in for the Admin Auth API calls this script makes. */
function fakeAuth(users: FakeUser[], options: { ignoreWrites?: boolean } = {}): Auth {
  const byEmail = (email: string): FakeUser => {
    const user = users.find((candidate) => candidate.email === email);
    if (user === undefined) {
      throw Object.assign(new Error(`no user with email ${email}`), {
        code: 'auth/user-not-found',
      });
    }
    return user;
  };
  const byUid = (uid: string): FakeUser => {
    const user = users.find((candidate) => candidate.uid === uid);
    if (user === undefined) {
      throw Object.assign(new Error(`no user with uid ${uid}`), { code: 'auth/user-not-found' });
    }
    return user;
  };

  return {
    getUserByEmail: async (email: string) => ({ ...byEmail(email) }),
    getUser: async (uid: string) => ({ ...byUid(uid) }),
    setCustomUserClaims: async (uid: string, claims: Record<string, unknown> | null) => {
      if (options.ignoreWrites === true) {
        return;
      }
      byUid(uid).customClaims = claims ?? {};
    },
  } as unknown as Auth;
}

describe('applyAdminClaim', () => {
  it('grants the claim and reads it back from the account', async () => {
    const auth = fakeAuth([{ uid: 'uid-1', email: 'admin@example.test' }]);

    const result = await applyAdminClaim(auth, { email: 'admin@example.test', admin: true });

    expect(result).toEqual({
      uid: 'uid-1',
      email: 'admin@example.test',
      admin: true,
      changed: true,
    });
  });

  it('removes the claim and reports no change when it was already absent', async () => {
    const auth = fakeAuth([{ uid: 'uid-1', email: 'admin@example.test' }]);

    expect(
      (await applyAdminClaim(auth, { email: 'admin@example.test', admin: true })).changed,
    ).toBe(true);
    expect(
      (await applyAdminClaim(auth, { email: 'admin@example.test', admin: false })).changed,
    ).toBe(true);
    expect(
      (await applyAdminClaim(auth, { email: 'admin@example.test', admin: false })).changed,
    ).toBe(false);
  });

  it('fails loudly when the claim does not stick', async () => {
    const auth = fakeAuth([{ uid: 'uid-1', email: 'admin@example.test' }], { ignoreWrites: true });

    await expect(
      applyAdminClaim(auth, { email: 'admin@example.test', admin: true }),
    ).rejects.toThrow(/did not stick/);
  });

  it('fails for an address with no account (the claim is not created out of nothing)', async () => {
    const auth = fakeAuth([{ uid: 'uid-1', email: 'admin@example.test' }]);

    await expect(
      applyAdminClaim(auth, { email: 'nobody@example.test', admin: true }),
    ).rejects.toThrow(/no user with email/);
  });
});

describe('runCli', () => {
  it('prints the usage and does nothing else for --help', async () => {
    const lines: string[] = [];

    const code = await runCli(['--help'], { write: (line) => lines.push(line) });

    expect(code).toBe(0);
    expect(lines).toEqual([USAGE]);
  });

  it('refuses to run with no credentials rather than borrowing the CLI login', async () => {
    await expect(
      runCli(['--email', 'admin@example.test', '--project', 'profause-web'], { env: {} }),
    ).rejects.toThrow(/No credentials/);
  });

  it('names the address and project it was given, never a built-in one', async () => {
    const lines: string[] = [];

    const code = await runCli(['--email', 'Admin@Example.Test', '--project', 'demo-profause-web'], {
      env: { FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099' },
      write: (line) => lines.push(line),
      openAuth: () => fakeAuth([{ uid: 'uid-1', email: 'admin@example.test' }]),
    });

    expect(code).toBe(0);
    expect(lines).toEqual([
      'auth emulator (project) demo-profause-web: granting the "admin" claim for admin@example.test',
      'done: uid uid-1 now has admin=true; the account must sign in again (or its token refresh) to carry it',
    ]);
  });

  it('surfaces a usage error as a ClaimScriptError', async () => {
    await expect(runCli(['--project', 'p-1'], { env: {} })).rejects.toBeInstanceOf(
      ClaimScriptError,
    );
  });
});
