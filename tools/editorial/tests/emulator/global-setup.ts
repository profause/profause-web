import { guard } from './guard.js';

/**
 * Runs once, before the runner collects anything. A throw here aborts the whole run, which
 * is what makes "unset FIRESTORE_EMULATOR_HOST" produce a named refusal and **zero tests
 * executed** instead of a file full of skipped or connection-errored rows.
 */
export default function setup(): void {
  const env = guard();
  // The subject goes to stdout so the run's own output says what it was pointed at.
  console.log(env.subject);
}
