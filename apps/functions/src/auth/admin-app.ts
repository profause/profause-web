import { getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';

/**
 * The Admin SDK app for this process.
 *
 * Firebase Functions does not create one: since the v2 generation the SDK no longer
 * initialises the Admin SDK as an import side effect, so `getAuth()` on its own throws
 * `app/no-app` — which is exactly what the Functions-emulator suite caught for
 * `bootstrapAdminClaim` before it ever reached a deploy. `initializeApp()` with no
 * arguments reads `FIREBASE_CONFIG` and the runtime's application default credentials,
 * which is what both Cloud Functions and the emulator provide.
 */
export function adminAuth(): Auth {
  const app: App = getApps()[0] ?? initializeApp();
  return getAuth(app);
}
