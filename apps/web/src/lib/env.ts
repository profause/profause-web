import { z } from 'zod';

/**
 * Browser environment contract — docs/ARCHITECTURE.md §6.
 *
 * The public site is statically generated and reads git at build time: with no
 * authentication and no Firebase web SDK there is no browser configuration left to
 * validate (ADR-006), so this schema is empty **on purpose**. It stays because it is
 * what the `.env.example` parity test measures against — a `PUBLIC_*` key cannot appear
 * in the template without failing `env.example.test.ts`, which is what makes the empty
 * set a gate rather than a loop over nothing.
 */
export const publicEnvSchema = z.object({});

export type PublicEnv = z.infer<typeof publicEnvSchema>;

/**
 * Every key the browser bundle may carry. Empty, and asserted empty in
 * `env.example.test.ts` rather than inferred from a loop that would pass over nothing.
 */
export const publicEnvKeys: ReadonlyArray<string> = Object.keys(publicEnvSchema.shape);
