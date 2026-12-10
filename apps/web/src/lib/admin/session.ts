/**
 * Who the dashboard thinks you are — P4-01.
 *
 * The decision lives in one pure function so it can be tested without a browser, and so
 * the rule it encodes ("admin" is the boolean `true` on the claim, nothing else) is stated
 * once. The UI is not the security boundary: `firestore.rules` denies a signed-in
 * non-admin every write and every unpublished read regardless of what this returns.
 */

export interface AdminUser {
  uid: string;
  email: string | null;
  displayName: string | null;
}

export type AdminSession =
  | { status: 'signed-out' }
  /** Signed in with Google, but the account holds no `admin` claim. */
  | { status: 'unauthorized'; user: AdminUser }
  | { status: 'admin'; user: AdminUser };

/** The subset of a Firebase user this module reads. */
export interface SessionUserLike {
  uid: string;
  email: string | null;
  displayName: string | null;
}

export function toAdminUser(user: SessionUserLike): AdminUser {
  return { uid: user.uid, email: user.email, displayName: user.displayName };
}

/**
 * Maps an auth state plus token claims to a session.
 *
 * Only `claims.admin === true` is an administrator. A string `"true"`, `1`, a missing
 * claim or a failed token read are all "signed in, not authorized" — the same rule the
 * rules engine applies with `request.auth.token.get('admin', false) == true`.
 */
export function resolveSession(
  user: SessionUserLike | null,
  claims: Record<string, unknown> | null,
): AdminSession {
  if (user === null) {
    return { status: 'signed-out' };
  }

  if (claims?.['admin'] === true) {
    return { status: 'admin', user: toAdminUser(user) };
  }

  return { status: 'unauthorized', user: toAdminUser(user) };
}

/** True only for an administrator: the dashboard refuses to query Firestore without it. */
export function canReadAdminData(session: AdminSession): session is { status: 'admin'; user: AdminUser } {
  return session.status === 'admin';
}
