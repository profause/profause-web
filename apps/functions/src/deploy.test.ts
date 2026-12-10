import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Deploy contract for apps/functions (ADR-003).
 *
 * Firebase Hosting/Cloud Build uploads `apps/functions` and runs a fresh
 * `npm install --omit=dev` in that directory, outside the workspace. A private
 * workspace package such as `@profause-web/shared` or a `file:`/`workspace:`
 * specifier cannot resolve there, so every runtime dependency must come from
 * the npm registry. Everything else is bundled by esbuild (scripts/build.mjs).
 */
interface PackageManifest {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  main?: string;
  engines?: { node?: string };
}

const manifest = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
) as PackageManifest;

/** The only dependency the deployed bundle resolves at runtime. */
const RUNTIME_DEPENDENCY = 'firebase-functions';

/**
 * Packages the Functions runtime provides or that arrive as a dependency of
 * `firebase-functions`; they may be marked `external` in the esbuild config
 * without being listed in this manifest.
 */
const RUNTIME_PROVIDED = ['firebase-admin'];

/** A registry version range: `1.2.3`, `^1.2.3`, `~1.2.3`, `>=1.2.3 <2`. */
const REGISTRY_RANGE = /^[\^~]?\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;

const runtimeDeps = manifest.dependencies ?? {};
const optionalDeps = manifest.optionalDependencies ?? {};
const devDeps = manifest.devDependencies ?? {};

function esbuildExternals(): string[] {
  const source = readFileSync(new URL('../scripts/build.mjs', import.meta.url), 'utf8');
  const match = /external:\s*\[([^\]]*)\]/.exec(source);
  // Returning `[]` here made the check below pass vacuously: a refactor that hoists
  // the array into a `const` (so the literal is no longer inline) disabled it silently.
  expect(
    match,
    'scripts/build.mjs must keep the esbuild externals as an inline `external: [...]` array',
  ).not.toBeNull();
  if (match === null) {
    return [];
  }

  return [...match[1].matchAll(/'([^']+)'|"([^"]+)"/g)].map((entry) => entry[1] ?? entry[2]);
}

describe('Functions deploy contract', () => {
  it('declares firebase-functions as its only runtime dependency', () => {
    expect(Object.keys(runtimeDeps)).toEqual([RUNTIME_DEPENDENCY]);
  });

  it('resolves every runtime dependency from the npm registry', () => {
    for (const [name, range] of Object.entries({ ...runtimeDeps, ...optionalDeps })) {
      expect(range, `${name} must be a registry version range`).toMatch(REGISTRY_RANGE);
    }
  });

  it('declares no workspace package as a runtime dependency', () => {
    for (const name of Object.keys({ ...runtimeDeps, ...optionalDeps })) {
      expect(name).not.toMatch(/^@profause-web\//);
    }
  });

  it('declares firebase-functions as the only firebase-* runtime dependency', () => {
    const firebaseDeps = Object.keys(runtimeDeps).filter((name) => name.startsWith('firebase-'));

    expect(firebaseDeps).toEqual([RUNTIME_DEPENDENCY]);
  });

  it('names no workspace package in any dependency field', () => {
    // `npm install --omit=dev` still resolves devDependencies to build the tree,
    // so `@profause-web/shared: "*"` 404s against the registry even as a dev
    // dependency. Nothing deployed imports it (esbuild inlines `zod`, and the
    // shared contracts are type-only or test-only here), so the deployable
    // manifest names no workspace package at all. npm still links every
    // workspace into the root node_modules, which is what `check` and `test` use.
    const workspaceDeps = [
      ...Object.keys(runtimeDeps),
      ...Object.keys(devDeps),
      ...Object.keys(optionalDeps),
      ...Object.keys(manifest.peerDependencies ?? {}),
    ].filter((name) => name.startsWith('@profause-web/'));

    expect(workspaceDeps).toEqual([]);
  });

  it('keeps bundled-only registry packages in devDependencies', () => {
    // Bundled into lib/index.js by esbuild, so they must not be installed on deploy.
    expect(devDeps).toHaveProperty('zod');
  });

  it('externalises only packages available at runtime', () => {
    const allowed = new Set([...Object.keys(runtimeDeps), ...RUNTIME_PROVIDED]);
    const unexpected = esbuildExternals().filter((name) => !allowed.has(name));

    expect(unexpected).toEqual([]);
  });

  it('points main at the esbuild bundle and pins the runtime Node version', () => {
    expect(manifest.main).toBe('lib/index.js');
    expect(manifest.engines?.node).toBe('22');
  });
});
