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

  /**
   * The emptiness is asserted by name rather than iterated: the old check was a `for` over
   * this same list, which over an empty list passes whatever the template says — the
   * fails-open shape. Adding a browser-visible key is a decision against ADR-006, so it
   * takes two edits — this expectation, and the template parity below — plus a reason in
   * the diff. The key list here; the template below.
   */
  it('declares no browser key at all, because the public site reads no environment (ADR-006)', () => {
    expect(publicEnvKeys, 'a PUBLIC_ key is a browser-side config; ADR-006 removed them').toEqual(
      [],
    );
  });

  it('declares exactly the public keys the list knows about, which today is none', () => {
    // The template is the only env file in git, so a `PUBLIC_*` line here is the first
    // sign of a browser-side config coming back. The other half — a key the list carries
    // and the template does not document — is the expectation above.
    const examplePublicKeys = [...example.keys()].filter((key) => key.startsWith('PUBLIC_'));
    expect(examplePublicKeys.sort()).toEqual([...publicEnvKeys].sort());
  });

  /**
   * Two kinds of template line look alike and are not. One whose reader was **deleted**
   * — `FUNCTIONS_ADMIN_EMAILS`, whose allow-list P4R-04 removed — offers a variable
   * nothing can ever read again: a trap. One whose reader is **contracted** —
   * `FIREBASE_SERVICE_ACCOUNT_JSON` for the CI snapshot and `tools/editorial`, and
   * `EDITORIAL_OPERATOR` for the local CLI P4R-03 adds (documented in
   * `docs/ARCHITECTURE.md` §6) — is a contract, and its line and this pin move together
   * (F57) so that the CLI lane never has to widen them.
   *
   * Pinning the exact set is what keeps the difference visible. Without it, putting the
   * dead line back red nothing at all, because every other assertion here filters on
   * `PUBLIC_` or names one key; a removal whose control cannot fail is not a removal.
   */
  it('carries exactly these variables, so a dead one cannot come back quietly', () => {
    expect([...example.keys()].sort()).toEqual([
      'EDITORIAL_OPERATOR',
      'FIREBASE_SERVICE_ACCOUNT_JSON',
    ]);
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
