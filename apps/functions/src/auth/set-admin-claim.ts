import { pathToFileURL } from 'node:url';
import { applicationDefault, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';

/**
 * Sets or removes the `admin` custom claim (ADR-004).
 *
 * This is the documented claim-setting path: the address is a parameter, never a
 * constant, and nothing here is reachable from a browser. Run it with:
 *
 *   GOOGLE_APPLICATION_CREDENTIALS=/path/to/service-account.json \
 *     node apps/functions/src/auth/set-admin-claim.ts --email <address> --project <project-id>
 *
 * Against the Auth emulator (no credentials, no real project):
 *
 *   FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 \
 *     node apps/functions/src/auth/set-admin-claim.ts --email <address> --project demo-profause-web
 *
 * The Firebase CLI on this host is authenticated as the owner's own account, so a script
 * that borrowed those credentials would prove nothing about the admin-only path. The
 * emulator tests exercise this file with a token minted for a fake user instead.
 */

export interface ClaimRequest {
  email: string;
  admin: boolean;
  projectId: string;
}

export const USAGE = `Usage: node apps/functions/src/auth/set-admin-claim.ts --email <address> [options]

Sets the "admin" custom claim on the account with that email (ADR-004).

  --email <address>     required; the Google account that becomes an administrator
  --admin=false         remove the claim instead of granting it
  --project <id>        the Firebase project (default: FIREBASE_PROJECT_ID, GCLOUD_PROJECT)

Credentials come from the environment: GOOGLE_APPLICATION_CREDENTIALS for the real
project, or FIREBASE_AUTH_EMULATOR_HOST for the Auth emulator.`;

export class ClaimScriptError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = 'ClaimScriptError';
  }
}

function parseBoolean(flag: string, value: string): boolean {
  if (['true', '1', 'yes'].includes(value.toLowerCase())) {
    return true;
  }
  if (['false', '0', 'no'].includes(value.toLowerCase())) {
    return false;
  }
  throw new ClaimScriptError(`${flag} must be true or false, got "${value}".`);
}

/**
 * Parses the command line. Deliberately strict: an unknown flag, a missing value or a
 * missing `--email` is an error, because the alternative to a refused run is an
 * administrator granted by accident.
 */
export function parseCliArgs(
  argv: readonly string[],
  env: Record<string, string | undefined> = process.env,
): ClaimRequest {
  let email: string | undefined;
  let admin = true;
  let projectId: string | undefined = env.FIREBASE_PROJECT_ID ?? env.GCLOUD_PROJECT;

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === undefined) {
      continue;
    }

    const equals = argument.indexOf('=');
    const flag = equals === -1 ? argument : argument.slice(0, equals);
    const inlineValue = equals === -1 ? undefined : argument.slice(equals + 1);

    const take = (): string => {
      if (inlineValue !== undefined) {
        return inlineValue;
      }
      const next = argv[index + 1];
      if (next === undefined || next.startsWith('--')) {
        throw new ClaimScriptError(`${flag} needs a value.\n${USAGE}`);
      }
      index += 1;
      return next;
    };

    switch (flag) {
      case '--email':
        email = take().trim().toLowerCase();
        break;
      case '--admin':
        admin = parseBoolean(flag, take());
        break;
      case '--project':
        projectId = take().trim();
        break;
      default:
        throw new ClaimScriptError(`Unknown argument "${flag}".\n${USAGE}`);
    }
  }

  if (email === undefined || email === '') {
    throw new ClaimScriptError(`--email is required.\n${USAGE}`);
  }
  if (!/^[^@\s]+@[^@\s]+$/.test(email)) {
    throw new ClaimScriptError(`"${email}" is not an email address.`);
  }
  if (projectId === undefined || projectId === '') {
    throw new ClaimScriptError(`--project is required (or set FIREBASE_PROJECT_ID).\n${USAGE}`);
  }

  return { email, admin, projectId };
}

/**
 * The custom claims a document should carry after the change: `admin: true` granted, or
 * removed from the existing set. Other claims are preserved — this script owns one key,
 * not the token.
 */
export function mergeAdminClaim(
  existing: Record<string, unknown> | undefined,
  admin: boolean,
): Record<string, unknown> {
  const claims: Record<string, unknown> = { ...(existing ?? {}) };
  if (admin) {
    claims.admin = true;
  } else {
    delete claims.admin;
  }
  return claims;
}

export interface ApplyResult {
  uid: string;
  email: string;
  admin: boolean;
  /** False when the account already had the requested state. */
  changed: boolean;
}

/** Applies the claim and reads it back, so the reported state is the stored state. */
export async function applyAdminClaim(
  auth: Auth,
  request: { email: string; admin: boolean },
): Promise<ApplyResult> {
  const user = await auth.getUserByEmail(request.email);
  const before = user.customClaims?.admin === true;
  await auth.setCustomUserClaims(user.uid, mergeAdminClaim(user.customClaims, request.admin));

  const verified = await auth.getUser(user.uid);
  const after = verified.customClaims?.admin === true;
  if (after !== request.admin) {
    throw new ClaimScriptError(
      `the claim did not stick for ${request.email}: expected admin=${request.admin}, read back admin=${after}`,
    );
  }

  return { uid: user.uid, email: request.email, admin: after, changed: before !== after };
}

/** Opens an Admin Auth client for the project: the real one unless a test injects a fake. */
export type OpenAuth = (projectId: string, env: Record<string, string | undefined>) => Auth;

const openAdminAuth: OpenAuth = (projectId, env) => {
  const existing = getApps()[0];
  if (existing !== undefined) {
    return getAuth(existing);
  }

  // applicationDefault() reads GOOGLE_APPLICATION_CREDENTIALS; runCli has already refused
  // to get this far without one. Against the emulator the credentials are ignored and
  // FIREBASE_AUTH_EMULATOR_HOST is what addresses it, so only the project id is passed.
  const app =
    env.FIREBASE_AUTH_EMULATOR_HOST === undefined
      ? initializeApp({ credential: applicationDefault(), projectId })
      : initializeApp({ projectId });

  return getAuth(app);
};

export interface RunCliOptions {
  env?: Record<string, string | undefined>;
  write?: (line: string) => void;
  /** Injected by tests so the whole run can be asserted without an emulator. */
  openAuth?: OpenAuth;
}

/** Runs the script end to end and returns the process exit code. */
export async function runCli(
  argv: readonly string[],
  options: RunCliOptions = {},
): Promise<number> {
  const env = options.env ?? process.env;
  const write = options.write ?? ((line: string) => console.log(line));

  if (argv.includes('--help') || argv.includes('-h')) {
    write(USAGE);
    return 0;
  }

  const request = parseCliArgs(argv, env);

  const emulatorHost = env.FIREBASE_AUTH_EMULATOR_HOST;
  if (emulatorHost === undefined && env.GOOGLE_APPLICATION_CREDENTIALS === undefined) {
    throw new ClaimScriptError(
      'No credentials. Set GOOGLE_APPLICATION_CREDENTIALS to a service-account file, or ' +
        'FIREBASE_AUTH_EMULATOR_HOST to use the Auth emulator. This script never borrows the ' +
        'Firebase CLI login: that account is the administrator it is meant to authorize.',
    );
  }

  const auth = (options.openAuth ?? openAdminAuth)(request.projectId, env);

  write(
    `${emulatorHost === undefined ? 'project' : 'auth emulator (project)'} ${request.projectId}: ` +
      `${request.admin ? 'granting' : 'removing'} the "admin" claim for ${request.email}`,
  );

  const result = await applyAdminClaim(auth, { email: request.email, admin: request.admin });
  write(
    result.changed
      ? `done: uid ${result.uid} now has admin=${result.admin}; the account must sign in again (or its token refresh) to carry it`
      : `no change: uid ${result.uid} already had admin=${result.admin}`,
  );

  return 0;
}

/** True only when this file is the entry point, so importing it in a test runs nothing. */
export const invokedDirectly: boolean =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  runCli(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    });
}
