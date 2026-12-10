import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  assertDeclaredAndExternal,
  assertNoInlinedExternals,
  assertRequiresExternals,
  MUST_STAY_EXTERNAL,
  REQUIRED_IN_BUNDLE,
} from '../scripts/bundle-gate.mjs';

/**
 * Deploy contract for apps/functions (ADR-003, 2026-12-10 amendment).
 *
 * Firebase Hosting/Cloud Build uploads `apps/functions` and runs a fresh
 * `npm install --omit=dev` in that directory, outside the workspace. A private
 * workspace package such as `@profause-web/shared` or a `file:`/`workspace:`
 * specifier cannot resolve there, so every runtime dependency must come from
 * the npm registry. Everything else is bundled by esbuild (scripts/build.mjs).
 *
 * The amendment allows exactly two runtime dependencies — `firebase-functions` and
 * `firebase-admin` — and both must be externalised, because `firebase-admin` loads
 * optional native modules that an inlined copy cannot resolve. The set is pinned here
 * from both sides: an external that is not declared fails, and a declared dependency
 * that is not external fails. The gates that inspect the artifact live in
 * `scripts/bundle-gate.mjs` and are exercised below on synthetic input, so this file
 * tests the checks themselves rather than restating them.
 *
 * P4R-04 relaxed one gate and this file records why: ADR-006 deleted the recovery callable
 * that was the only importer of `firebase-admin`, so `lib/index.js` no longer requires it.
 * The artifact assertion is now "the bundle requires what it imports" (`REQUIRED_IN_BUNDLE`)
 * plus "every must-stay-external package is declared and external" (`assertDeclaredAndExternal`),
 * and the second half is what keeps an inlined or uninstalled SDK from shipping. Phase 5's
 * ingestion imports the SDK again and `REQUIRED_IN_BUNDLE` grows with it — an edit to a
 * pinned list, not a new gate.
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

/** The complete set of dependencies the deployed bundle resolves at runtime. */
const RUNTIME_DEPENDENCIES = ['firebase-admin', 'firebase-functions'] as const;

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
 * A version with no range operator at all. Runtime dependencies are pinned this way:
 * the deploy install resolves them without a lockfile from this directory, so `^` and
 * `~` would let the host pick a different SDK than the one tested here.
 */
const EXACT_VERSION = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;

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
const runtimeDependencyNames = Object.keys(runtimeDeps).sort();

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

/** Externals that no dependency declares: the deploy host would have to supply them anyway. */
function undeclaredExternals(
  externals: readonly string[],
  declared: readonly string[],
): readonly string[] {
  const declaredSet = new Set(declared);

  return externals.filter((name) => !declaredSet.has(name));
}

/** Declared runtime dependencies that the bundle would inline: the other direction. */
function unexternalisedDependencies(
  declared: readonly string[],
  externals: readonly string[],
): readonly string[] {
  return declared.filter((name) => !externals.includes(name));
}

describe('Functions deploy contract', () => {
  it('declares exactly firebase-admin and firebase-functions at runtime', () => {
    expect(runtimeDependencyNames).toEqual([...RUNTIME_DEPENDENCIES]);
  });

  it('pins every runtime dependency to an exact version', () => {
    // Not a range: `npm install` in the uploaded directory has no lockfile here, so a
    // caret would let the deploy host install an SDK this branch never ran against.
    for (const [name, version] of Object.entries(runtimeDeps)) {
      expect(version, `dependencies.${name} must be an exact version: ${version}`).toMatch(
        EXACT_VERSION,
      );
    }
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
    expect(range).not.toMatch(EXACT_VERSION);
    expect(pinningMessage('devDependencies', 'vendor-thing', range)).toBe(
      'devDependencies.vendor-thing must be an exact version or a ^/~ range (the deploy installs outside the workspace): >=1.2.3 <2',
    );
  });

  it('declares no workspace package as a runtime dependency', () => {
    for (const name of Object.keys({ ...runtimeDeps, ...optionalDeps })) {
      expect(name).not.toMatch(/^@profause-web\//);
    }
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
    expect(runtimeDeps).not.toHaveProperty('zod');
  });

  it('externalises only declared runtime dependencies', () => {
    expect(undeclaredExternals(esbuildExternals(), runtimeDependencyNames)).toEqual([]);
  });

  it('reports an external that no dependency declares', () => {
    // Negative control for the check above: without it, deleting the assertion would
    // look identical to a config that is simply correct.
    expect(
      undeclaredExternals(
        ['firebase-functions', 'firebase-admin', 'some-sdk'],
        ['firebase-functions'],
      ),
    ).toEqual(['firebase-admin', 'some-sdk']);
  });

  it('externalises every declared runtime dependency', () => {
    // A missing external is bundled instead of resolved, so the bundle silently absorbs
    // a package the deploy host is meant to supply — and `firebase-admin` cannot survive
    // that. Dropping `firebase-admin` from the externals array must fail here.
    expect(unexternalisedDependencies(runtimeDependencyNames, esbuildExternals())).toEqual([]);
  });

  it('reports a declared dependency that is not externalised', () => {
    // Negative control: this is the exact state a revert of the amendment's build half
    // would produce, and it must be a failure rather than a pass.
    expect(
      unexternalisedDependencies(['firebase-admin', 'firebase-functions'], ['firebase-functions']),
    ).toEqual(['firebase-admin']);
  });

  it('forbids bundling either runtime dependency', () => {
    // The gate's own list, and the reason it exists: firebase-admin resolves optional
    // native modules at load time, so an inlined copy throws from inside the SDK.
    for (const name of RUNTIME_DEPENDENCIES) {
      expect(MUST_STAY_EXTERNAL).toContain(name);
    }
    expect(() => assertNoInlinedExternals(['src/index.ts'])).not.toThrow();
  });

  it('fails the build when firebase-admin is inlined', () => {
    // Negative control for the artifact gate: the real metafile shape of an inlined SDK.
    expect(() =>
      assertNoInlinedExternals([
        'src/index.ts',
        'node_modules/firebase-admin/lib/app/index.js',
        'node_modules/firebase-functions/lib/index.js',
      ]),
    ).toThrow(/refusing to ship a bundle that inlines firebase-admin, firebase-functions/);
  });

  it('fails the build when esbuild reports no inputs', () => {
    // Otherwise an empty metafile makes the inline check pass without looking at anything.
    expect(() => assertNoInlinedExternals([])).toThrow(/no bundled inputs/);
  });

  it('requires exactly the externals the entry point imports', () => {
    // Today that is `firebase-functions` alone: nothing in src/ imports the Admin SDK since
    // P4R-04 deleted the callable. The list is pinned so that removing an import cannot
    // quietly relax the check, and adding one has to update this row.
    expect([...REQUIRED_IN_BUNDLE]).toEqual(['firebase-functions']);

    expect(() => assertRequiresExternals('require("lodash")')).toThrow(
      /does not require firebase-functions/,
    );
    expect(() =>
      assertRequiresExternals('require("firebase-functions/v2/https"); exports.health = 1;'),
    ).not.toThrow();
  });

  it('does not require firebase-admin in the bundle while nothing imports it', () => {
    // The other direction of the relaxation, and the control that shows it is a choice:
    // a bundle with the SDK inlined and no require is accepted only because the manifest and
    // the externals array are checked instead (the suite below). If Phase 5 imports the SDK
    // and forgets to reinstate the artifact half, this row is where the reviewer looks.
    expect([...MUST_STAY_EXTERNAL]).toContain('firebase-admin');
    expect([...REQUIRED_IN_BUNDLE]).not.toContain('firebase-admin');
    expect(() => assertRequiresExternals('require("firebase-functions/v2/https")')).not.toThrow();
  });

  it('accepts the real manifest and build config', () => {
    // The live pair, so a change to either half fails here rather than at deploy time.
    expect(() =>
      assertDeclaredAndExternal(runtimeDeps, esbuildExternals(), MUST_STAY_EXTERNAL),
    ).not.toThrow();
  });

  it('fails when a must-stay-external package is not declared as a dependency', () => {
    expect(() =>
      assertDeclaredAndExternal(
        { 'firebase-functions': '7.4.0' },
        esbuildExternals(),
        MUST_STAY_EXTERNAL,
      ),
    ).toThrow(/not declared in dependencies: firebase-admin/);
  });

  it('fails when a must-stay-external package is missing from the externals array', () => {
    // The state a revert of the amendment's build half produces: declared, so npm installs
    // it, but not external, so esbuild inlines it — which is the one thing ADR-003 forbids.
    expect(() =>
      assertDeclaredAndExternal(runtimeDeps, ['firebase-functions'], MUST_STAY_EXTERNAL),
    ).toThrow(/not listed in `external`: firebase-admin/);
  });

  it('runs every artifact gate from scripts/build.mjs', () => {
    // Source read, and the one thing this suite cannot show by importing: that the build
    // actually calls the gates — all three, including the relaxed pair. `npm -w apps/functions run build` is the execution
    // evidence; this keeps a refactor from removing the call and leaving the gates tested
    // but unused.
    const source = readFileSync(new URL('../scripts/build.mjs', import.meta.url), 'utf8');

    expect(source).toMatch(/assertNoInlinedExternals\(/);
    expect(source).toMatch(/assertDeclaredAndExternal\(/);
    expect(source).toMatch(/assertRequiresExternals\(/);
  });

  it('points main at the esbuild bundle and pins the runtime Node version', () => {
    expect(manifest.main).toBe('lib/index.js');
    expect(manifest.engines?.node).toBe('22');
  });
});
