import {
  GoogleAuthProvider,
  browserLocalPersistence,
  getAuth,
  onAuthStateChanged,
  setPersistence,
  signInWithPopup,
  signOut as firebaseSignOut,
  type Auth,
} from 'firebase/auth';
import { getFirebaseApp } from '../firebase/client';
import { resolveSession, type AdminSession } from './session';

/**
 * Browser-side authentication for the dashboard (P4-01).
 *
 * Google only (owner decision, 2026-12-10): the Google provider is the single sign-in
 * path and no email/password API is imported anywhere in `apps/web`, so there is no
 * password reset, policy or credential-stuffing surface to own. Signing in grants
 * nothing on its own — `session.ts` decides, and the rules decide again.
 *
 * Nothing here runs at import time: the dashboard page is statically generated, and a
 * module-level Firebase call would break the build (P1-05).
 */

let auth: Auth | undefined;

export function getAdminAuth(): Auth {
  auth ??= getAuth(getFirebaseApp());
  return auth;
}

/** Test-only reset so the singleton can be asserted in isolation. */
export function resetAdminAuth(): void {
  auth = undefined;
}

/**
 * Opens the Google account picker. `browserLocalPersistence` is set first so a reload of
 * the dashboard keeps the session; that is the "session persistence" requirement, and it
 * is explicit rather than relying on the SDK default.
 */
export async function signInWithGoogle(): Promise<void> {
  const client = getAdminAuth();
  await setPersistence(client, browserLocalPersistence);
  await signInWithPopup(client, new GoogleAuthProvider());
}

export async function signOutAdmin(): Promise<void> {
  await firebaseSignOut(getAdminAuth());
}

/**
 * Subscribes to the session and reports a resolution for every auth state change.
 *
 * The claim is read from a forced token refresh, so an account granted the role while
 * signed in does not have to wait an hour — and an account that lost it stops being an
 * administrator on the next check. A failed read resolves as "signed in, not authorized":
 * an unverifiable claim must never be treated as an admin claim.
 */
export function watchAdminSession(onChange: (session: AdminSession) => void): () => void {
  return onAuthStateChanged(getAdminAuth(), (user) => {
    if (user === null) {
      onChange(resolveSession(null, null));
      return;
    }

    void user.getIdTokenResult(true).then(
      (result) => onChange(resolveSession(user, result.claims)),
      () => onChange(resolveSession(user, null)),
    );
  });
}
