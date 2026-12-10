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

/**
 * A pinned registry version: `1.2.3`, `^1.2.3`, `~1.2.3`, and a prerelease or build
 * suffix such as `1.2.3-beta.1` or `1.2.3+build.5`.
 *
 * Rejected by design: any range that is not a single pinned version (`>=`, `||`,
 * partials like `1.2` or `1.x`), any dist-tag (`latest`), and every off-registry
 * specifier (`*`, `workspace:`, `file:`, `link:`, `git+`, `npm:` alias). Exact pins
 * are the policy in this repository, so a floating range fails on purpose — the
 * rule is not "is this valid npm syntax".
 */
const REGISTRY_RANGE = /^[\^~]?\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;

/**
 * The failure text for a dependency that is not a pinned registry version. Shared
 * with the test that pins the policy, so widening `REGISTRY_RANGE` has to argue
 * with this wording instead of just turning a suite green.
 */
function pinningMessage(field: string, name: string, range: string): string {
  return `${field}.${name} must be an exact version or a ^/~ range (the deploy installs outside the workspace): ${range}`;
}

const runtimeDeps = manifest.dependencies ?? {};
const optionalDeps = manifest.optionalDependencies ?? {};
const devDeps = manifest.devDependencies ?? {};

function esbuildExternals(): string[] {
  // Comments are stripped before the match — block comments first, so the `//` pass
  // cannot leave fragments of a `*/` line behind. A commented-out copy of the array
  // must not stand in for the config esbuild actually reads.
  //
  // What this cannot see, so the next reader knows the boundary: it reads an inline
  // array only. A hoisted `const` fails the not-null assert below, which is the
  // intended answer, and a string literal containing `external: [...]` would still be
  // read as config — theoretical in a twenty-line script, named instead of defended.
  const source = readFileSync(new URL('../scripts/build.mjs', import.meta.url), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
  const match = /^\s*external:\s*\[([^\]]*)\]/m.exec(source);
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

  it('resolves every declared dependency from the npm registry', () => {
    // A `file:`, `link:`, `workspace:` or `git+` specifier is unreachable in every
    // dependency field, because Cloud Build installs this directory as a standalone
    // tree outside the workspace. The name-based workspace check below stays as a
    // second, narrower rule.
    const fields = {
      dependencies: runtimeDeps,
      devDependencies: devDeps,
      optionalDependencies: optionalDeps,
      peerDependencies: manifest.peerDependencies ?? {},
    };

    for (const [field, deps] of Object.entries(fields)) {
      for (const [name, range] of Object.entries(deps)) {
        expect(range, pinningMessage(field, name, range)).toMatch(REGISTRY_RANGE);
      }
    }
  });

  it('rejects a floating range with a message that states the pinning policy', () => {
    // Pins the policy, not the syntax: `>=1.2.3 <2` resolves from the registry but is
    // not a pin, so widening REGISTRY_RANGE to allow it has to remove this test too.
    const range = '>=1.2.3 <2';

    expect(range).not.toMatch(REGISTRY_RANGE);
    expect(pinningMessage('devDependencies', 'vendor-thing', range)).toBe(
      'devDependencies.vendor-thing must be an exact version or a ^/~ range (the deploy installs outside the workspace): >=1.2.3 <2',
    );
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

  it('externalises every package the runtime provides', () => {
    // The other direction: a missing external is bundled instead of resolved, so the
    // bundle silently absorbs a package the deploy host is meant to supply.
    const externals = esbuildExternals();
    const missing = [...Object.keys(runtimeDeps), ...RUNTIME_PROVIDED].filter(
      (name) => !externals.includes(name),
    );

    expect(missing).toEqual([]);
  });

  it('points main at the esbuild bundle and pins the runtime Node version', () => {
    expect(manifest.main).toBe('lib/index.js');
    expect(manifest.engines?.node).toBe('22');
  });
});
