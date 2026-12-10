import { afterEach, describe, expect, it, vi } from 'vitest';
import { getPublicEnv, parsePublicEnv, publicEnvKeys, resetPublicEnv } from './env';

const validEnv = {
  PUBLIC_FIREBASE_API_KEY: 'placeholder-api-key',
  PUBLIC_FIREBASE_AUTH_DOMAIN: 'profause-web-dev.firebaseapp.com',
  PUBLIC_FIREBASE_PROJECT_ID: 'profause-web-dev',
  PUBLIC_FIREBASE_STORAGE_BUCKET: 'profause-web-dev.firebasestorage.app',
  PUBLIC_FIREBASE_MESSAGING_SENDER_ID: '000000000000',
  PUBLIC_FIREBASE_APP_ID: '1:000000000000:web:placeholder',
};

afterEach(() => {
  vi.unstubAllEnvs();
  resetPublicEnv();
});

describe('public env', () => {
  it('declares the six Firebase web keys from the environment contract', () => {
    expect([...publicEnvKeys].sort()).toEqual([
      'PUBLIC_FIREBASE_API_KEY',
      'PUBLIC_FIREBASE_APP_ID',
      'PUBLIC_FIREBASE_AUTH_DOMAIN',
      'PUBLIC_FIREBASE_MESSAGING_SENDER_ID',
      'PUBLIC_FIREBASE_PROJECT_ID',
      'PUBLIC_FIREBASE_STORAGE_BUCKET',
    ]);
  });

  it('parses a complete environment', () => {
    expect(parsePublicEnv(validEnv)).toEqual(validEnv);
  });

  it('names every missing key in the error message', () => {
    const { PUBLIC_FIREBASE_API_KEY: _key, PUBLIC_FIREBASE_APP_ID: _appId, ...partial } = validEnv;
    let message = '';
    try {
      parsePublicEnv(partial);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain('PUBLIC_FIREBASE_API_KEY');
    expect(message).toContain('PUBLIC_FIREBASE_APP_ID');
  });

  it('treats an empty value as missing', () => {
    expect(() => parsePublicEnv({ ...validEnv, PUBLIC_FIREBASE_PROJECT_ID: '' })).toThrow(
      /PUBLIC_FIREBASE_PROJECT_ID/,
    );
  });

  it('ignores unrelated variables and caches the parsed result', () => {
    vi.stubEnv('PUBLIC_FIREBASE_API_KEY', validEnv.PUBLIC_FIREBASE_API_KEY);
    vi.stubEnv('PUBLIC_FIREBASE_AUTH_DOMAIN', validEnv.PUBLIC_FIREBASE_AUTH_DOMAIN);
    vi.stubEnv('PUBLIC_FIREBASE_PROJECT_ID', validEnv.PUBLIC_FIREBASE_PROJECT_ID);
    vi.stubEnv('PUBLIC_FIREBASE_STORAGE_BUCKET', validEnv.PUBLIC_FIREBASE_STORAGE_BUCKET);
    vi.stubEnv('PUBLIC_FIREBASE_MESSAGING_SENDER_ID', validEnv.PUBLIC_FIREBASE_MESSAGING_SENDER_ID);
    vi.stubEnv('PUBLIC_FIREBASE_APP_ID', validEnv.PUBLIC_FIREBASE_APP_ID);
    vi.stubEnv('SOME_OTHER_VARIABLE', 'ignored');

    const first = getPublicEnv();
    const second = getPublicEnv();

    expect(first).toEqual(validEnv);
    expect(second).toBe(first);
    expect(Object.keys(first)).not.toContain('SOME_OTHER_VARIABLE');
  });
});
