import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { getPublicEnv } from '../env';

let app: FirebaseApp | undefined;

/**
 * Lazy singleton over the validated public env (P1-05).
 *
 * Deliberately side-effect free at module load: the static build imports this
 * module without initialising a Firebase app, and no Admin SDK code may ever
 * live under apps/web (docs/ARCHITECTURE.md §7).
 */
export function getFirebaseApp(): FirebaseApp {
  if (app) {
    return app;
  }

  const env = getPublicEnv();
  const existing = getApps()[0];

  app =
    existing ??
    initializeApp({
      apiKey: env.PUBLIC_FIREBASE_API_KEY,
      authDomain: env.PUBLIC_FIREBASE_AUTH_DOMAIN,
      projectId: env.PUBLIC_FIREBASE_PROJECT_ID,
      storageBucket: env.PUBLIC_FIREBASE_STORAGE_BUCKET,
      messagingSenderId: env.PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
      appId: env.PUBLIC_FIREBASE_APP_ID,
    });

  return app;
}

/** Test-only reset so singleton behaviour can be asserted in isolation. */
export function resetFirebaseApp(): void {
  app = undefined;
}
