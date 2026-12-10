import { getApps } from 'firebase/app';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetPublicEnv } from '../env';
import { getFirebaseApp, resetFirebaseApp } from './client';

const validEnv = {
  PUBLIC_FIREBASE_API_KEY: 'placeholder-api-key',
  PUBLIC_FIREBASE_AUTH_DOMAIN: 'profause-web-dev.firebaseapp.com',
  PUBLIC_FIREBASE_PROJECT_ID: 'profause-web-dev',
  PUBLIC_FIREBASE_STORAGE_BUCKET: 'profause-web-dev.firebasestorage.app',
  PUBLIC_FIREBASE_MESSAGING_SENDER_ID: '000000000000',
  PUBLIC_FIREBASE_APP_ID: '1:000000000000:web:placeholder',
};

beforeEach(() => {
  for (const [key, value] of Object.entries(validEnv)) {
    vi.stubEnv(key, value);
  }
});

afterEach(() => {
  vi.unstubAllEnvs();
  resetPublicEnv();
  resetFirebaseApp();
});

describe('firebase client', () => {
  it('creates the app once and returns the same instance', () => {
    const appsBefore = getApps().length;

    const first = getFirebaseApp();
    const second = getFirebaseApp();

    expect(second).toBe(first);
    expect(getApps()).toHaveLength(appsBefore + 1);
    expect(first.options.projectId).toBe('profause-web-dev');
  });

  it('fails with the missing variable name instead of a Firebase error', () => {
    vi.unstubAllEnvs();
    resetPublicEnv();
    vi.stubEnv('PUBLIC_FIREBASE_API_KEY', validEnv.PUBLIC_FIREBASE_API_KEY);
    resetFirebaseApp();

    expect(() => getFirebaseApp()).toThrow(/PUBLIC_FIREBASE_AUTH_DOMAIN/);
  });
});
