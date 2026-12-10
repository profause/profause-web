import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { publicEnvKeys, publicEnvSchema } from './env';

const examplePath = fileURLToPath(new URL('../../../../.env.example', import.meta.url));

function readExample(): Map<string, string> {
  const entries = new Map<string, string>();
  const text = readFileSync(examplePath, 'utf8');

  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (line === '' || line.startsWith('#')) {
      continue;
    }
    const separator = line.indexOf('=');
    expect(separator, `malformed line in .env.example: ${line}`).toBeGreaterThan(0);
    entries.set(line.slice(0, separator).trim(), line.slice(separator + 1).trim());
  }

  return entries;
}

describe('.env.example', () => {
  const example = readExample();

  /**
   * The emptiness is asserted, not iterated: a `for` over an empty key list passes
   * whatever the template says, which is the fails-open shape. Adding a browser-visible
   * key is a decision against ADR-006, so it takes two edits — this expectation and the
   * `publicEnvSchema` it measures — and a reason in the diff.
   */
  it('declares no browser key at all, because the public site reads no environment (ADR-006)', () => {
    expect(publicEnvKeys, 'a PUBLIC_ key is a browser-side config; ADR-006 removed them').toEqual(
      [],
    );
    expect(
      Object.keys(publicEnvSchema.shape),
      'the schema and the template are two halves of one contract',
    ).toEqual([]);
  });

  it('declares exactly the public keys the schema knows about, which today is none', () => {
    // The template is the only env file in git, so a `PUBLIC_*` line here is the first
    // sign of a browser-side config coming back. The other half — a schema key the
    // template does not document — is the expectation above.
    const examplePublicKeys = [...example.keys()].filter((key) => key.startsWith('PUBLIC_'));
    expect(examplePublicKeys.sort()).toEqual([...publicEnvKeys].sort());
  });

  it('keeps the Admin SDK credential out of the browser and unfilled', () => {
    expect(example.get('FIREBASE_SERVICE_ACCOUNT_JSON')).toBe('');
    expect(example.has('PUBLIC_FIREBASE_SERVICE_ACCOUNT_JSON')).toBe(false);
  });

  it('contains placeholders, not credentials', () => {
    for (const [key, value] of example) {
      expect(value, `${key} looks like a real secret`).not.toMatch(/-----BEGIN [A-Z ]+-----/);
      expect(value, `${key} looks like a Google API key`).not.toMatch(/AIza[0-9A-Za-z_-]{35}/);
      expect(value, `${key} looks like a private key`).not.toMatch(/private_key/i);
    }
  });
});
