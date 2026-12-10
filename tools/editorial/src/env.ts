import { z } from 'zod';
import { parseOperator, type Operator } from './operator.js';

/**
 * The CLI's environment contract (docs/ARCHITECTURE.md §6) and its two targets.
 *
 * There are exactly two ways this program may run, and both are decided here rather than
 * by whichever way the Admin SDK happens to resolve credentials:
 *
 * - **emulator** — `FIRESTORE_EMULATOR_HOST` and `FIREBASE_STORAGE_EMULATOR_HOST` are set,
 *   no credential is anywhere in the environment, and the project id starts with `demo-`.
 * - **service account** — no emulator host, and `FIREBASE_SERVICE_ACCOUNT_JSON` carries the
 *   account as a JSON value. Never a path: the repository must contain no pointer to a key
 *   file, and an env var that is a path invites committing the file it names.
 *
 * Every refusal names the variable it is about, so a misconfiguration reads as a sentence
 * instead of as a connection error from the SDK.
 */

export const EMULATOR_VARIABLES = {
  firestore: 'FIRESTORE_EMULATOR_HOST',
  storage: 'FIREBASE_STORAGE_EMULATOR_HOST',
} as const;

/** Real credentials, in either spelling the Google libraries accept. */
export const CREDENTIAL_VARIABLES = [
  'GOOGLE_APPLICATION_CREDENTIALS',
  'FIREBASE_SERVICE_ACCOUNT_JSON',
] as const;

/** A demo project id is what tells the emulators apart from a real project. */
export const DEMO_PROJECT_PREFIX = 'demo-';

const FALLBACK_EMULATOR_PROJECT = 'demo-profause-web';

const serviceAccountSchema = z.object({
  project_id: z.string().min(1),
  client_email: z.email(),
  private_key: z.string().min(1),
});

export interface EmulatorTarget {
  kind: 'emulator';
  projectId: string;
  firestoreHost: string;
  storageHost: string;
  /** What the process is pointed at, printed once by the suite so a green run carries its subject. */
  describe: string;
}

export interface ServiceAccountTarget {
  kind: 'service-account';
  projectId: string;
  clientEmail: string;
  credentialsJson: string;
  describe: string;
}

export type EditorialTarget = EmulatorTarget | ServiceAccountTarget;

export interface EditorialEnv {
  operator: Operator;
  target: EditorialTarget;
}

function read(source: Record<string, string | undefined>, key: string): string {
  return (source[key] ?? '').trim();
}

export function requireOperator(source: Record<string, string | undefined>): Operator {
  const raw = read(source, 'EDITORIAL_OPERATOR');
  if (raw === '') {
    throw new Error(
      'EDITORIAL_OPERATOR is not set. It records who ran the command as "name <email>" on every ReviewEvent; refusal here is what stops the CLI writing an unattributed event.',
    );
  }
  return parseOperator(raw);
}

/** True when anything at all points at an emulator — a half-set pair must refuse, not fall through. */
export function isEmulator(source: Record<string, string | undefined>): boolean {
  return Object.values(EMULATOR_VARIABLES).some((key) => read(source, key) !== '');
}

export function emulatorTarget(source: Record<string, string | undefined>): EmulatorTarget {
  const missing = Object.values(EMULATOR_VARIABLES).filter((key) => read(source, key) === '');
  if (missing.length > 0) {
    throw new Error(
      `Refusing to run: ${missing.join(' and ')} not set. Start the emulators with \`firebase emulators:exec --only firestore,storage\`, which exports both, instead of pointing this at a project.`,
    );
  }

  const credentials = CREDENTIAL_VARIABLES.filter((key) => read(source, key) !== '');
  if (credentials.length > 0) {
    throw new Error(
      `Refusing to run against the emulator with real credentials in the environment: ${credentials.join(', ')} is set. Unset it — the emulator needs no account, and a run holding both is the one that can address the real project.`,
    );
  }

  const projectId =
    read(source, 'FIREBASE_PROJECT_ID') ||
    read(source, 'GCLOUD_PROJECT') ||
    FALLBACK_EMULATOR_PROJECT;
  if (!projectId.startsWith(DEMO_PROJECT_PREFIX)) {
    throw new Error(
      `Refusing to run: emulator project id ${JSON.stringify(projectId)} does not start with "${DEMO_PROJECT_PREFIX}", which is what distinguishes an emulator project from a real one.`,
    );
  }

  const firestoreHost = read(source, EMULATOR_VARIABLES.firestore);
  const storageHost = read(source, EMULATOR_VARIABLES.storage);
  return {
    kind: 'emulator',
    projectId,
    firestoreHost,
    storageHost,
    describe: `emulator: firestore ${firestoreHost}, storage ${storageHost}, project ${projectId}, no service account`,
  };
}

export function serviceAccountTarget(
  source: Record<string, string | undefined>,
): ServiceAccountTarget {
  const json = read(source, 'FIREBASE_SERVICE_ACCOUNT_JSON');
  if (json === '') {
    throw new Error(
      'Neither an emulator host nor FIREBASE_SERVICE_ACCOUNT_JSON is set. Supply the service account as a JSON value in that variable — never as a path, and never committed.',
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON.');
  }

  const account = serviceAccountSchema.safeParse(parsed);
  if (!account.success) {
    const problems = account.error.issues
      .map((issue) => `${issue.path.join('.') || '(root)'} (${issue.message})`)
      .join('; ');
    throw new Error(`FIREBASE_SERVICE_ACCOUNT_JSON is invalid: ${problems}.`);
  }

  return {
    kind: 'service-account',
    projectId: account.data.project_id,
    clientEmail: account.data.client_email,
    credentialsJson: json,
    describe: `project ${account.data.project_id}, service account ${account.data.client_email}`,
  };
}

export function parseEditorialEnv(source: Record<string, string | undefined>): EditorialEnv {
  const operator = requireOperator(source);
  const target = isEmulator(source) ? emulatorTarget(source) : serviceAccountTarget(source);
  return { operator, target };
}
