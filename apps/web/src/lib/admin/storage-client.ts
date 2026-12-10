import { getStorage, type FirebaseStorage } from 'firebase/storage';
import { getFirebaseApp } from '../firebase/client';

/**
 * The dashboard's Storage handle: lazy, so the statically generated admin pages import
 * this module without initialising Firebase at build time (P1-05).
 */
let storage: FirebaseStorage | undefined;

export function getStorageClient(): FirebaseStorage {
  storage ??= getStorage(getFirebaseApp());
  return storage;
}

/** Test-only reset so the singleton can be asserted in isolation. */
export function resetStorageClient(): void {
  storage = undefined;
}
