import { describe, expect, it } from 'vitest';
import { decideBootstrapClaim, normalizeEmail } from './bootstrap-admin-claim.js';

/**
 * The recovery allow-list (ADR-004, single administrator). Every branch is asserted here
 * because the callable itself is a thin wrapper: if this table is wrong, the wrapper
 * hands the claim to the wrong account.
 */

const ALLOW = ['owner@example.test'] as const;

describe('decideBootstrapClaim', () => {
  it('grants the claim to a signed-in, verified, listed address', () => {
    expect(
      decideBootstrapClaim({
        signedIn: true,
        email: 'owner@example.test',
        emailVerified: true,
        allowList: ALLOW,
      }),
    ).toEqual({ grant: true, email: 'owner@example.test' });
  });

  it('refuses an unauthenticated caller', () => {
    expect(
      decideBootstrapClaim({
        signedIn: false,
        email: 'owner@example.test',
        emailVerified: true,
        allowList: ALLOW,
      }),
    ).toEqual({ grant: false, reason: 'unauthenticated' });
  });

  it('refuses a token with no email', () => {
    expect(
      decideBootstrapClaim({
        signedIn: true,
        email: undefined,
        emailVerified: true,
        allowList: ALLOW,
      }),
    ).toEqual({ grant: false, reason: 'no-email' });
  });

  it('refuses an unverified address: an unverified email is a claim on a mailbox, not ownership', () => {
    expect(
      decideBootstrapClaim({
        signedIn: true,
        email: 'owner@example.test',
        emailVerified: false,
        allowList: ALLOW,
      }),
    ).toEqual({ grant: false, reason: 'unverified-email' });
  });

  it('refuses everybody while the allow-list is empty, which is the default', () => {
    expect(
      decideBootstrapClaim({
        signedIn: true,
        email: 'owner@example.test',
        emailVerified: true,
        allowList: [],
      }),
    ).toEqual({ grant: false, reason: 'allow-list-empty' });
    expect(
      decideBootstrapClaim({
        signedIn: true,
        email: 'owner@example.test',
        emailVerified: true,
        allowList: ['   ', ''],
      }),
    ).toEqual({ grant: false, reason: 'allow-list-empty' });
  });

  it('refuses an address that is not on the list', () => {
    expect(
      decideBootstrapClaim({
        signedIn: true,
        email: 'someone-else@example.test',
        emailVerified: true,
        allowList: ALLOW,
      }),
    ).toEqual({ grant: false, reason: 'not-listed' });
  });

  it('compares addresses case-insensitively and tolerates spacing in the env value', () => {
    expect(
      decideBootstrapClaim({
        signedIn: true,
        email: 'Owner@Example.Test',
        emailVerified: true,
        allowList: ['  OWNER@example.test ', 'other@example.test'],
      }),
    ).toEqual({ grant: true, email: 'owner@example.test' });
  });
});

describe('normalizeEmail', () => {
  it('trims and lowercases', () => {
    expect(normalizeEmail('  Owner@Example.Test ')).toBe('owner@example.test');
  });
});
