import { getApps, initializeApp, type App } from 'firebase-admin/app';

/**
 * The Admin SDK app for this process.
 *
 * Firebase Functions does not create one: since the v2 generation the SDK no longer
 * initialises the Admin SDK as an import side effect, so `getFirestore()` on its own throws
 * `app/no-app` — the defect the Functions emulator caught in Phase 4. `initializeApp()` with
 * no arguments reads `FIREBASE_CONFIG` and the runtime's application default credentials,
 * which is what both Cloud Functions and the emulator provide.
 *
 * ADR-006 (no authentication) deleted the only caller this initialiser had: the
 * `bootstrapAdminClaim` recovery callable that granted the `admin` custom claim, together
 * with the script that set it and the allow-list that decided who got it. The initialiser
 * stays because Phase 5's ingestion needs the same one, and two ways to get it wrong is one
 * too many. Until then nothing in the deployed bundle imports it, which is why
 * `scripts/bundle-gate.mjs` checks that `firebase-admin` is *declared and externalised*
 * rather than that `lib/index.js` requires it.
 */
export function adminApp(): App {
  return getApps()[0] ?? initializeApp();
}
