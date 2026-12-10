import { onCall, HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import { adminEmailAllowList, getFunctionsEnv } from '../env';
import { logger } from '../logging.js';
import { REGION } from '../health.js';
import { adminAuth } from './admin-app.js';
import { mergeAdminClaim } from './set-admin-claim.js';

/**
 * The recovery path for a single-administrator project (ADR-004).
 *
 * The owner's Google account is the only admin. If that account is lost, the claim cannot
 * be set by signing in — so this callable exists: it grants the claim to the caller when
 * the caller's verified email is in `FUNCTIONS_ADMIN_EMAILS` (Functions env, server side,
 * unset by default). It is not a second admin mechanism:
 *
 *  - it never reads a client-supplied email: the address comes from the verified ID token;
 *  - it can only touch the caller's own uid;
 *  - with an empty allow-list it refuses everybody;
 *  - it logs every decision, including the refusals and the reason.
 *
 * It is deployed (`src/index.ts` exports it): returning the claim to a locked project is
 * worth the second runtime dependency, which ADR-003's 2026-12-10 amendment allows.
 * `firebase-admin` is declared with an exact version in `dependencies` and externalised in
 * `scripts/build.mjs`, and `src/deploy.test.ts` pins both facts.
 */

export type BootstrapDenial =
  'unauthenticated' | 'no-email' | 'unverified-email' | 'allow-list-empty' | 'not-listed';

export type BootstrapDecision =
  { grant: true; email: string } | { grant: false; reason: BootstrapDenial };

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export interface BootstrapInput {
  signedIn: boolean;
  email: string | null | undefined;
  emailVerified: boolean;
  allowList: readonly string[];
}

/** The whole decision, as a pure function so every branch is testable without a token. */
export function decideBootstrapClaim(input: BootstrapInput): BootstrapDecision {
  if (!input.signedIn) {
    return { grant: false, reason: 'unauthenticated' };
  }

  const email = normalizeEmail(input.email ?? '');
  if (email === '') {
    return { grant: false, reason: 'no-email' };
  }
  if (!input.emailVerified) {
    return { grant: false, reason: 'unverified-email' };
  }

  const allowList = input.allowList.map(normalizeEmail).filter((entry) => entry !== '');
  if (allowList.length === 0) {
    return { grant: false, reason: 'allow-list-empty' };
  }
  if (!allowList.includes(email)) {
    return { grant: false, reason: 'not-listed' };
  }

  return { grant: true, email };
}

/**
 * Callable: grants the `admin` claim to the caller when they are on the recovery
 * allow-list. Returns `{ admin: true }`; the caller must refresh their token.
 */
export const bootstrapAdminClaim = onCall({ region: REGION }, async (request: CallableRequest) => {
  const auth = request.auth;
  if (auth === undefined) {
    throw new HttpsError('unauthenticated', 'Sign in before claiming an administrator role.');
  }

  const decision = decideBootstrapClaim({
    signedIn: true,
    email: auth.token.email,
    emailVerified: auth.token.email_verified === true,
    allowList: adminEmailAllowList(getFunctionsEnv()),
  });

  if (!decision.grant) {
    logger.warn('bootstrap admin claim refused', { uid: auth.uid, reason: decision.reason });
    throw new HttpsError('permission-denied', `Bootstrap admin claim refused: ${decision.reason}.`);
  }

  const users = adminAuth();
  const user = await users.getUser(auth.uid);
  await users.setCustomUserClaims(user.uid, mergeAdminClaim(user.customClaims, true));
  logger.info('bootstrap admin claim granted', { uid: user.uid, email: decision.email });

  return { admin: true };
});
