import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { adminEmailAllowList, functionsEnvKeys, parseEnv, parseFunctionsEnv } from './env.js';

describe('functions env', () => {
  it('declares the documented Functions keys', () => {
    expect([...functionsEnvKeys]).toEqual(['FUNCTIONS_ADMIN_EMAILS']);
  });

  it('accepts an empty environment in Phase 1 (no Function secret is required yet)', () => {
    expect(parseFunctionsEnv({})).toEqual({});
  });

  it('ignores unrelated variables from the process environment', () => {
    const parsed = parseFunctionsEnv({
      FUNCTIONS_ADMIN_EMAILS: ' owner@example.com ',
      GOOGLE_APPLICATION_CREDENTIALS: '/tmp/service-account.json',
    });
    expect(parsed).toEqual({ FUNCTIONS_ADMIN_EMAILS: 'owner@example.com' });
  });

  it('fails fast, naming the key, when a declared variable is required', () => {
    const schema = z.object({ FUNCTIONS_NEWS_FEED_URL: z.url() });

    expect(() => parseEnv(schema, ['FUNCTIONS_NEWS_FEED_URL'], {})).toThrow(
      /FUNCTIONS_NEWS_FEED_URL/,
    );
    expect(() =>
      parseEnv(schema, ['FUNCTIONS_NEWS_FEED_URL'], { FUNCTIONS_NEWS_FEED_URL: 'nope' }),
    ).toThrow(/FUNCTIONS_NEWS_FEED_URL/);
  });

  it('normalises the admin bootstrap allow-list', () => {
    expect(
      adminEmailAllowList({ FUNCTIONS_ADMIN_EMAILS: ' A@Example.com, b@example.com , ,' }),
    ).toEqual(['a@example.com', 'b@example.com']);
    expect(adminEmailAllowList({})).toEqual([]);
  });
});
