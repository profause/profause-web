import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { functionsEnvKeys, parseEnv, parseFunctionsEnv } from './env.js';

describe('functions env', () => {
  it('declares no key yet, and says so instead of passing over an empty set', () => {
    // The bootstrap allow-list that used to be here was removed by ADR-006 with the Phase 4
    // feature it served. An empty contract is a real state — Phase 5 adds the ingestion keys —
    // but the row is written as an equality so that silently losing a declared key fails here.
    expect([...functionsEnvKeys]).toEqual([]);
  });

  it('accepts an empty environment while no Function secret is required', () => {
    expect(parseFunctionsEnv({})).toEqual({});
  });

  it('ignores unrelated variables from the process environment', () => {
    const parsed = parseFunctionsEnv({
      FUNCTIONS_NEWS_FEED_URL: 'https://example.test/feed.xml',
      GOOGLE_APPLICATION_CREDENTIALS: '/tmp/service-account.json',
    });
    expect(parsed).toEqual({});
  });

  it('fails fast, naming the key, when a declared variable is required', () => {
    // The mechanism the empty schema still needs: a Phase 5 key that is missing or malformed
    // must throw with its name, not be read as an empty string.
    const schema = z.object({ FUNCTIONS_NEWS_FEED_URL: z.url() });

    expect(() => parseEnv(schema, ['FUNCTIONS_NEWS_FEED_URL'], {})).toThrow(
      /FUNCTIONS_NEWS_FEED_URL/,
    );
    expect(() =>
      parseEnv(schema, ['FUNCTIONS_NEWS_FEED_URL'], { FUNCTIONS_NEWS_FEED_URL: 'nope' }),
    ).toThrow(/FUNCTIONS_NEWS_FEED_URL/);
  });
});
