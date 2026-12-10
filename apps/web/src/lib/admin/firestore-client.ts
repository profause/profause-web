import { getFirestore, type Firestore } from 'firebase/firestore';
import { getFirebaseApp } from '../firebase/client';

/**
 * The dashboard's Firestore handle: a lazy singleton over the app from
 * `../firebase/client.ts`. Lazy because the admin pages are statically generated and a
 * module-level Firestore call would run during the build (P1-05).
 */
let firestore: Firestore | undefined;

export function getFirestoreClient(): Firestore {
  firestore ??= getFirestore(getFirebaseApp());
  return firestore;
}

/** Test-only reset so the singleton can be asserted in isolation. */
export function resetFirestoreClient(): void {
  firestore = undefined;
}
