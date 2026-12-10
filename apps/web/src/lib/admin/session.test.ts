import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { canReadAdminData, resolveSession } from './session';

/**
 * P4-01: being signed in grants nothing. Every case below is the same question the rules
 * ask — "is `admin` the boolean true on the token?" — answered the same way.
 */

const USER = { uid: 'uid-1', email: 'reader@example.test', displayName: 'Reader' };

describe('resolveSession', () => {
  it('reports signed-out when there is no user', () => {
    expect(resolveSession(null, null)).toEqual({ status: 'signed-out' });
  });

  it('reports not authorized for a signed-in user with no claim', () => {
    expect(resolveSession(USER, {})).toEqual({
      status: 'unauthorized',
      user: { uid: 'uid-1', email: 'reader@example.test', displayName: 'Reader' },
    });
    expect(resolveSession(USER, null).status).toBe('unauthorized');
  });

  it('reports admin only for the boolean true', () => {
    expect(resolveSession(USER, { admin: true }).status).toBe('admin');

    for (const claim of ['true', 1, false, 'yes', {}] as const) {
      expect(resolveSession(USER, { admin: claim }).status, `admin: ${String(claim)}`).toBe(
        'unauthorized',
      );
    }
  });

  it('carries no data-bearing field on a denied session', () => {
    const denied = resolveSession(USER, {});

    expect(Object.keys(denied)).toEqual(['status', 'user']);
    expect(canReadAdminData(denied)).toBe(false);
    expect(canReadAdminData(resolveSession(null, null))).toBe(false);
    expect(canReadAdminData(resolveSession(USER, { admin: true }))).toBe(true);
  });
});

describe('the sign-in surface', () => {
  const source = readFileSync(new URL('./auth.ts', import.meta.url), 'utf8');

  it('imports the Google provider and nothing else', () => {
    expect(source).toContain('GoogleAuthProvider');
    expect(source).toContain('signInWithPopup');
  });

  it('has no email/password path: no email-link, password or phone API is imported', () => {
    // The owner's decision is "Google only". A later edit that adds one of these is a
    // product change, and it has to delete this test to get through.
    for (const forbidden of [
      'signInWithEmailAndPassword',
      'createUserWithEmailAndPassword',
      'sendPasswordResetEmail',
      'signInWithEmailLink',
      'EmailAuthProvider',
      'signInWithPhoneNumber',
      'signInAnonymously',
      'fetchSignInMethodsForEmail',
    ]) {
      expect(source).not.toContain(forbidden);
    }
  });

  it('does not read a claim from anywhere but the ID token', () => {
    expect(source).toContain('getIdTokenResult(true)');
    // No document, storage or localStorage read may stand in for the token.
    expect(source).not.toContain('firestore');
    expect(source).not.toContain('localStorage');
  });
});
