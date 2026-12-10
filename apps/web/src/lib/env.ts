import { z } from 'zod';

/**
 * Public environment contract — docs/ARCHITECTURE.md §6.
 * Every key here is part of the browser bundle by design (Firebase web config),
 * so it is supplied by the environment and never hardcoded.
 */
export const publicEnvSchema = z.object({
  PUBLIC_FIREBASE_API_KEY: z.string().min(1),
  PUBLIC_FIREBASE_AUTH_DOMAIN: z.string().min(1),
  PUBLIC_FIREBASE_PROJECT_ID: z.string().min(1),
  PUBLIC_FIREBASE_STORAGE_BUCKET: z.string().min(1),
  PUBLIC_FIREBASE_MESSAGING_SENDER_ID: z.string().min(1),
  PUBLIC_FIREBASE_APP_ID: z.string().min(1),
});

export type PublicEnv = z.infer<typeof publicEnvSchema>;

export const publicEnvKeys = Object.keys(publicEnvSchema.shape) as ReadonlyArray<keyof PublicEnv>;

/**
 * Parse a set of environment variables, failing fast with the name of every
 * key that is missing or empty. Pure: it never reads `import.meta.env`.
 */
export function parsePublicEnv(source: Record<string, string | undefined>): PublicEnv {
  const picked: Record<string, string | undefined> = {};
  for (const key of publicEnvKeys) {
    picked[key] = source[key];
  }

  const result = publicEnvSchema.safeParse(picked);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `${issue.path.join('.')} (${issue.message})`)
      .join('; ');
    throw new Error(
      `Invalid public environment: ${problems}. ` +
        'Copy .env.example to apps/web/.env and fill in the Firebase web config (docs/ARCHITECTURE.md §6).',
    );
  }

  return result.data;
}

let cached: PublicEnv | undefined;

/** Validated public environment, parsed once per process. */
export function getPublicEnv(): PublicEnv {
  cached ??= parsePublicEnv(import.meta.env as unknown as Record<string, string | undefined>);
  return cached;
}

/** Test-only reset so the singleton can be re-initialised with different env values. */
export function resetPublicEnv(): void {
  cached = undefined;
}
