import { z } from 'zod';

/**
 * Cloud Functions environment contract — docs/ARCHITECTURE.md §6.
 * Secrets are declared here and supplied as Firebase Secret Manager params;
 * nothing in this file may be imported by apps/web.
 *
 * The schema is deliberately empty right now: Phase 1 needed no Function secret, ADR-006
 * deleted the bootstrap allow-list (`FUNCTIONS_ADMIN_EMAILS`) along with the Phase 4 feature
 * it served, and the first real key arrives with news ingestion in Phase 5. The fail-fast path below is
 * shared and tested, so a future required key fails the same way instead of being read with
 * `process.env.X ?? ''`.
 */
export const functionsEnvSchema = z.object({});

export type FunctionsEnv = z.infer<typeof functionsEnvSchema>;

export const functionsEnvKeys = Object.keys(functionsEnvSchema.shape) as ReadonlyArray<
  keyof FunctionsEnv
>;

const ENV_SOURCE_HINT =
  'Functions variables are documented in .env.example and set in the Functions runtime (docs/ARCHITECTURE.md §6).';

/** Parse an environment, failing fast with the name of every bad or missing key. */
export function parseEnv<T>(
  schema: z.ZodType<T>,
  keys: readonly string[],
  source: Record<string, string | undefined>,
): T {
  const picked: Record<string, string | undefined> = {};
  for (const key of keys) {
    picked[key] = source[key];
  }

  const result = schema.safeParse(picked);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `${issue.path.join('.') || '(root)'} (${issue.message})`)
      .join('; ');
    throw new Error(`Invalid Functions environment: ${problems}. ${ENV_SOURCE_HINT}`);
  }

  return result.data;
}

export function parseFunctionsEnv(source: Record<string, string | undefined>): FunctionsEnv {
  return parseEnv(functionsEnvSchema, functionsEnvKeys, source);
}

let cached: FunctionsEnv | undefined;

/** Validated Functions environment, parsed once per process. */
export function getFunctionsEnv(): FunctionsEnv {
  cached ??= parseFunctionsEnv(process.env);
  return cached;
}
