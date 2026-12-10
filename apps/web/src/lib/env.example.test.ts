import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { publicEnvKeys } from './env';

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

  it('documents every public key the web app requires', () => {
    for (const key of publicEnvKeys) {
      expect(example.has(key), `.env.example is missing ${key}`).toBe(true);
      expect(example.get(key), `${key} has no placeholder value`).not.toBe('');
    }
  });

  it('declares no public key that the schema does not know about', () => {
    const examplePublicKeys = [...example.keys()].filter((key) => key.startsWith('PUBLIC_'));
    expect(examplePublicKeys.sort()).toEqual([...publicEnvKeys].sort());
  });

  it('documents the CI-only service account without exposing it to the browser', () => {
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
