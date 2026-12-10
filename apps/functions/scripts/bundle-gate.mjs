/**
 * Post-build gates for lib/index.js (ADR-003, 2026-12-10 amendment).
 *
 * These live in their own module rather than inline in `build.mjs` so `src/deploy.test.ts`
 * can exercise the checks that gate the real artifact instead of asserting that some text
 * appears in a script. Each function throws on failure and returns undefined on success.
 */

/**
 * Packages the deploy host must resolve, not the bundle.
 *
 * `firebase-admin` is the one that matters: it resolves optional native modules and data
 * files at load time, so an inlined copy fails inside the SDK at runtime instead of here.
 */
export const MUST_STAY_EXTERNAL = Object.freeze(['firebase-admin', 'firebase-functions']);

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
 * Fail when the bundle does not `require()` a package that must be external.
 *
 * The other direction of the same claim: an inlined package leaves no require behind, so
 * this catches the case the metafile check would only see if esbuild reported inputs.
 *
 * @param {string} bundleSource contents of lib/index.js
 * @param {readonly string[]} mustStayExternal packages the bundle must require
 */
export function assertRequiresExternals(bundleSource, mustStayExternal = MUST_STAY_EXTERNAL) {
  const missing = mustStayExternal.filter((name) => !bundleSource.includes(`require("${name}`));

  if (missing.length > 0) {
    throw new Error(
      `lib/index.js does not require ${missing.join(', ')}; expected an external require.`,
    );
  }
}
