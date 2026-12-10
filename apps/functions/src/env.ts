import { z } from 'zod';

/**
 * Cloud Functions environment contract — docs/ARCHITECTURE.md §6.
 * Secrets are declared here and supplied as Firebase Secret Manager params;
 * nothing in this file may be imported by apps/web.
 *
 * Phase 1 needs no Function secret yet: the first one (`FUNCTIONS_*`) arrives
 * with the news pipeline in Phase 5. The fail-fast path below is shared, so a
 * future required key fails the same way.
 */
export const functionsEnvSchema = z.object({
  /** ADR-004 bootstrap allow-list of admin emails, comma separated. Optional. */
  FUNCTIONS_ADMIN_EMAILS: z.string().trim().optional(),
});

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

/** Bootstrap allow-list from FUNCTIONS_ADMIN_EMAILS, normalised. */
export function adminEmailAllowList(env: FunctionsEnv): string[] {
  return (env.FUNCTIONS_ADMIN_EMAILS ?? '')
    .split(',')
    .map((email) => email.trim().toLowerCase())
    .filter((email) => email.length > 0);
}
