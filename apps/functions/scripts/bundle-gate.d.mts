/**
 * Types for `bundle-gate.mjs`, which `scripts/build.mjs` and `src/deploy.test.ts` both
 * import. Kept beside the module so a change to its exports is a type error, not a
 * runtime one.
 */
export declare const MUST_STAY_EXTERNAL: readonly string[];

export declare function assertNoInlinedExternals(
  bundledInputs: readonly string[],
  mustStayExternal?: readonly string[],
): void;

export declare function assertRequiresExternals(
  bundleSource: string,
  mustStayExternal?: readonly string[],
): void;
