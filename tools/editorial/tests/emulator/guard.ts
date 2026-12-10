import { parseEditorialEnv, type EditorialEnv, type EmulatorTarget } from '../../src/env.js';

/**
 * The emulator suite's entry check, run by `global-setup.ts` before any test is collected.
 *
 * Three things are refused by name rather than allowed to fail as an SDK connection error:
 * a half-set or absent pair of emulator hosts, a real credential in the environment, and a
 * host that is not loopback (so a run cannot reach the network — `env.ts` owns that rule).
 * The fourth thing it does is print what it checked, so a green run carries its subject.
 *
 * The AC's control is the reason this lives here rather than in each file: unsetting
 * `FIRESTORE_EMULATOR_HOST` must fail *this*, before the runner has executed a single test.
 */

export interface GuardedEnv extends EditorialEnv {
  target: EmulatorTarget;
  /** Printed once per run; names both hosts, the project and what was refused. */
  subject: string;
}

export function guard(source: Record<string, string | undefined> = process.env): GuardedEnv {
  const env = parseEditorialEnv(source);
  if (env.target.kind !== 'emulator') {
    throw new Error(
      `Refusing to run the editorial emulator suite against ${env.target.describe}: the suite needs both emulator hosts, and a service account is a real project.`,
    );
  }

  const subject = [
    `editorial emulator suite — ${env.target.describe}`,
    `operator ${env.operator.name} <${env.operator.email}>`,
    'checked: both hosts set, no credential variable set, both hosts loopback',
  ].join('; ');

  return { ...env, target: env.target, subject };
}
