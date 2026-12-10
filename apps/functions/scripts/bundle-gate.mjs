/**
 * Post-build gates for lib/index.js (ADR-003; relaxed 2026-12-10 by P4R-04).
 *
 * These live in their own module rather than inline in `build.mjs` so `src/deploy.test.ts`
 * can exercise the checks that gate the real artifact instead of asserting that some text
 * appears in a script. Each function throws on failure and returns undefined on success.
 *
 * **Why one gate changed shape (P4R-04).** ADR-006 deleted the recovery callable, which was
 * the only module importing `firebase-admin`, so `lib/index.js` no longer requires it — the
 * artifact-level assertion "the bundle requires firebase-admin" now has no importer to
 * describe, and keeping it would only be satisfied by importing the SDK for its own sake.
 * `assertRequiresExternals` therefore checks the packages the bundle must require *today*,
 * and `assertDeclaredAndExternal` checks the other half of the ADR-003 amendment against the
 * manifest and the build config: `firebase-admin` must be declared as a runtime dependency
 * and listed in `external`, or an inlined or missing SDK ships silently. When Phase 5's
 * ingestion imports the SDK, `REQUIRED_IN_BUNDLE` gains it again and the artifact half is
 * restored — that is a two-line change with a failing control either way.
 */

/**
 * Packages the deploy host must resolve, not the bundle.
 *
 * `firebase-admin` is the one that matters: it resolves optional native modules and data
 * files at load time, so an inlined copy fails inside the SDK at runtime instead of here.
 */
export const MUST_STAY_EXTERNAL = Object.freeze(['firebase-admin', 'firebase-functions']);

/**
 * Packages the bundle must `require()` today: exactly the ones its entry point reaches.
 * `firebase-admin` will return here when Phase 5's ingestion imports it (P4R-04).
 */
export const REQUIRED_IN_BUNDLE = Object.freeze(['firebase-functions']);

/**
 * Fail when esbuild inlined one of MUST_STAY_EXTERNAL into the bundle.
 *
 * @param {readonly string[]} bundledInputs metafile input paths
 * @param {readonly string[]} mustStayExternal packages that may not be inlined
 */
export function assertNoInlinedExternals(bundledInputs, mustStayExternal = MUST_STAY_EXTERNAL) {
  if (bundledInputs.length === 0) {
    // A metafile with no inputs would make the check below pass vacuously.
    throw new Error('esbuild reported no bundled inputs; the inline check cannot be trusted.');
  }

  const inlined = mustStayExternal.filter((name) =>
    bundledInputs.some((input) => input.includes(`node_modules/${name}/`)),
  );

  if (inlined.length > 0) {
    throw new Error(
      `refusing to ship a bundle that inlines ${inlined.join(', ')}: they must stay in ` +
        '`external` and be installed by the deploy host (ADR-003).',
    );
  }
}

/**
 * Fail when the bundle does not `require()` a package it must resolve at runtime.
 *
 * The artifact half of ADR-003: an inlined package leaves no require behind, so a package
 * the entry point imports but the bundle does not require is a bundle that resolved it from
 * somewhere else — or did not reach the code at all.
 *
 * @param {string} bundleSource contents of lib/index.js
 * @param {readonly string[]} requiredInBundle packages the bundle must require
 */
export function assertRequiresExternals(bundleSource, requiredInBundle = REQUIRED_IN_BUNDLE) {
  const missing = requiredInBundle.filter((name) => !bundleSource.includes(`require("${name}`));

  if (missing.length > 0) {
    throw new Error(
      `lib/index.js does not require ${missing.join(', ')}; expected an external require.`,
    );
  }
}

/**
 * Fail when a package that must stay external is not declared as a runtime dependency, or
 * was not listed in the `external` array the bundle was built with (P4R-04).
 *
 * This is the half of the ADR-003 amendment that survives without an importer: the deploy
 * host installs `dependencies` and esbuild leaves `external` alone, so a package must appear
 * in both lists or it is either inlined (esbuild does not know it is external) or absent at
 * runtime (npm was never told to install it).
 *
 * @param {Readonly<Record<string, string>>} declaredDependencies the manifest's `dependencies`
 * @param {readonly string[]} externals the `external` array passed to esbuild
 * @param {readonly string[]} mustStayExternal packages that must be declared and external
 */
export function assertDeclaredAndExternal(
  declaredDependencies,
  externals,
  mustStayExternal = MUST_STAY_EXTERNAL,
) {
  const undeclared = mustStayExternal.filter((name) => !(name in declaredDependencies));
  const notExternal = mustStayExternal.filter((name) => !externals.includes(name));

  if (undeclared.length > 0 || notExternal.length > 0) {
    const problems = [];
    if (undeclared.length > 0) {
      problems.push(`not declared in dependencies: ${undeclared.join(', ')}`);
    }
    if (notExternal.length > 0) {
      problems.push(`not listed in \`external\`: ${notExternal.join(', ')}`);
    }

    throw new Error(
      `runtime dependencies must be declared and externalised (ADR-003): ${problems.join('; ')}.`,
    );
  }
}
