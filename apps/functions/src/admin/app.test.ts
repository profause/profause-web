import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { deleteApp, getApps } from 'firebase-admin/app';
import { adminApp } from './app.js';

/**
 * The initialiser Phase 5's ingestion will use. It is exercised here rather than through
 * the emulator because nothing exports it yet (ADR-006 removed its only caller), and an
 * untested initialiser is exactly what produced `app/no-app` in Phase 4.
 *
 * `FIREBASE_CONFIG` is what the Cloud Functions runtime sets; the test supplies the same
 * shape so it never needs credentials or a network.
 */
describe('adminApp', () => {
  const original = process.env['FIREBASE_CONFIG'];

  beforeEach(() => {
    process.env['FIREBASE_CONFIG'] = JSON.stringify({ projectId: 'demo-profause-web' });
  });

  afterEach(async () => {
    // Leave the process as it was found: another suite in this worker may rely on there
    // being no initialised app.
    await Promise.all(getApps().map((app) => deleteApp(app)));
    if (original === undefined) {
      delete process.env['FIREBASE_CONFIG'];
    } else {
      process.env['FIREBASE_CONFIG'] = original;
    }
  });

  it('initialises one app from the runtime configuration', () => {
    const app = adminApp();

    expect(app.options.projectId).toBe('demo-profause-web');
    expect(getApps()).toHaveLength(1);
  });

  it('returns the app a previous call created instead of throwing', () => {
    // The failing case this row exists for: an unconditional `initializeApp()` throws
    // `app/duplicate-app` on the second call, which is a process that serves one request
    // and then fails every one after it.
    const first = adminApp();
    const second = adminApp();

    expect(second).toBe(first);
    expect(getApps()).toHaveLength(1);
  });
});
