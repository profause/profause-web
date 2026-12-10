import { describe, expect, it } from 'vitest';
import { toAdminError, validationError } from './errors';

/**
 * P4-03: a Firestore failure has to reach a rendered state, and "denied" must not read
 * like "offline". This mapping is the only place that decides which is which.
 */

describe('toAdminError', () => {
  it('marks a rules denial as denied, not retryable, and says nothing was changed', () => {
    const error = toAdminError(Object.assign(new Error('Missing or insufficient permissions.'), {
      code: 'permission-denied',
    }));

    expect(error.code).toBe('permission-denied');
    expect(error.denied).toBe(true);
    expect(error.retryable).toBe(false);
    expect(error.message).toContain('not authorized');
    expect(error.message).toContain('nothing was changed');
  });

  it('treats an expired session as denied and asks for a new sign-in', () => {
    expect(toAdminError({ code: 'unauthenticated' })).toMatchObject({
      code: 'unauthenticated',
      denied: true,
      retryable: false,
    });
  });

  it('marks transient codes as retryable and not denied', () => {
    for (const code of ['unavailable', 'deadline-exceeded', 'network-request-failed']) {
      expect(toAdminError({ code }), code).toMatchObject({ code, denied: false, retryable: true });
    }
  });

  it('says an item no longer exists instead of showing an empty form', () => {
    expect(toAdminError({ code: 'not-found' })).toMatchObject({
      code: 'not-found',
      denied: false,
      retryable: false,
    });
  });

  it('keeps an unknown failure visible with its code rather than silently swallowing it', () => {
    const error = toAdminError(new Error('boom'));

    expect(error.code).toBe('unknown');
    expect(error.message).toContain('boom');
    expect(error.denied).toBe(false);
    expect(error.retryable).toBe(false);
  });

  it('handles a thrown non-error without crashing the UI path', () => {
    expect(toAdminError('a string').code).toBe('unknown');
    expect(toAdminError(undefined).code).toBe('unknown');
  });
});

describe('validationError', () => {
  it('is never marked denied or retryable: nothing was sent', () => {
    expect(validationError('A published item needs a slug.')).toEqual({
      code: 'invalid-argument',
      message: 'A published item needs a slug.',
      denied: false,
      retryable: false,
    });
  });
});
