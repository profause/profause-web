/**
 * Error shape for the dashboard's data layer — P4-03.
 *
 * Every repository call resolves to `AdminResult`, never throws, so a Firestore failure
 * has to reach a rendered UI state: the page cannot end up showing an empty list because
 * a promise rejected somewhere. The mapping is here, in one place, because "denied" and
 * "offline" need different words in front of a person.
 */

export interface AdminError {
  /** Firebase error code, or `unknown` when the throw was not a Firebase error. */
  code: string;
  /** What to show the person, already phrased as a sentence. */
  message: string;
  /** The rules refused the request: retrying will not help until the claim changes. */
  denied: boolean;
  /** A transient failure: retrying may help. */
  retryable: boolean;
}

export type AdminResult<T> = { ok: true; data: T } | { ok: false; error: AdminError };

export function fail(error: AdminError): { ok: false; error: AdminError } {
  return { ok: false, error };
}

export function succeed<T>(data: T): { ok: true; data: T } {
  return { ok: true, data };
}

const TRANSIENT = new Set([
  'unavailable',
  'deadline-exceeded',
  'resource-exhausted',
  'aborted',
  'internal',
  'network-request-failed',
  'cancelled',
]);

/** Maps anything thrown by the Firebase SDK to a message the UI can render. */
export function toAdminError(error: unknown): AdminError {
  const code =
    typeof error === 'object' && error !== null && typeof (error as { code?: unknown }).code === 'string'
      ? ((error as { code: string }).code ?? 'unknown')
      : 'unknown';

  if (code === 'permission-denied') {
    return {
      code,
      message:
        'Your account is not authorized for this data. The rules refused the request, so nothing was changed.',
      denied: true,
      retryable: false,
    };
  }

  if (code === 'unauthenticated') {
    return {
      code,
      message: 'Your session expired. Sign in again to continue.',
      denied: true,
      retryable: false,
    };
  }

  if (code === 'not-found') {
    return {
      code,
      message: 'That item no longer exists. Reload the list to see the current state.',
      denied: false,
      retryable: false,
    };
  }

  if (TRANSIENT.has(code)) {
    return {
      code,
      message: 'Firestore is unreachable right now. Check your connection and try again.',
      denied: false,
      retryable: true,
    };
  }

  const detail = error instanceof Error ? error.message : 'no further detail';
  return {
    code,
    message: `The request failed (${code}): ${detail}`,
    denied: false,
    retryable: false,
  };
}

/** For a rejected form field: the request was not sent at all. */
export function validationError(message: string): AdminError {
  return { code: 'invalid-argument', message, denied: false, retryable: false };
}
