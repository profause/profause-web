import { cert, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { getStorage, type Storage } from 'firebase-admin/storage';
import type { EditorialTarget } from './env.js';

/**
 * The CLI's one Admin SDK initialiser, and the only place `firebase-admin` is imported in
 * this package (ADR-003: Admin SDK code lives in `apps/functions`, `tools/editorial` and CI
 * build scripts — never in `apps/web`, and this package is never uploaded by
 * `firebase deploy`).
 *
 * `getApps()[0] ?? initializeApp()` is deliberately *not* copied from
 * `apps/functions/src/admin/app.ts`: Functions may be handed an app by the runtime, while
 * this process owns exactly one and a second initialisation is a bug worth failing on.
 */
export interface EditorialServices {
  app: App;
  firestore: Firestore;
  storage: Storage;
  bucketName: string;
}

export function createServices(target: EditorialTarget): EditorialServices {
  if (getApps().length > 0) {
    throw new Error('the editorial CLI initialises exactly one Admin SDK app per process');
  }

  // The Firebase CLI exports FIREBASE_STORAGE_EMULATOR_HOST as `host:port`, while the
  // Storage client reads `STORAGE_EMULATOR_HOST` and wants a URL. Translating here keeps the
  // environment contract to the two names the Firebase tools already export; `env.ts` has
  // already refused both a non-loopback host and any real credential.
  if (target.kind === 'emulator') {
    process.env.STORAGE_EMULATOR_HOST = `http://${target.storageHost}`;
  }

  const app =
    target.kind === 'emulator'
      ? // No credential: the emulator accepts an unauthenticated Admin SDK. The two
        // FIRESTORE_EMULATOR_HOST / FIREBASE_STORAGE_EMULATOR_HOST variables are what move
        // the SDK's traffic to it, and `env.ts` has already refused a mixed configuration.
        initializeApp({ projectId: target.projectId })
      : initializeApp({
          credential: cert(JSON.parse(target.credentialsJson) as Record<string, string>),
          projectId: target.projectId,
        });

  return {
    app,
    firestore: getFirestore(app),
    storage: getStorage(app),
    // The bucket the Storage emulator serves and the one a deployed project has, derived
    // rather than configured: a second env variable would be a second thing to get wrong.
    bucketName: `${target.projectId}.appspot.com`,
  };
}
