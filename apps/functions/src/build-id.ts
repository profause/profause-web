/**
 * Identity of the bundle this code is running from (F17).
 *
 * `scripts/build.mjs` hashes `src/**` and `package.json`, embeds that id as `__BUILD_ID__`
 * in `lib/index.js`, and writes the same id to `lib/build-id.json` next to the bundle. The
 * Functions emulator loads a function's bundle at that instance's *first invocation* and
 * never reloads it — so the value below is the id of the code being *served*, not of
 * whatever `lib/` holds by the time a test asks. `health` returns it, and
 * `tests/functions/build-id-emulator.test.ts` fails naming both ids when they disagree: a
 * build that runs after the instance loaded describes code nobody is running, and every
 * assertion in that suite would then describe code nobody edited.
 *
 * Outside a build — a unit test importing `src/`, or `tsc` reading this file — the constant
 * is undeclared at runtime, so the `typeof` probe (which never throws on an undeclared name)
 * falls back to `source`. A bundle that reports `source` is a bundle whose `define` was
 * dropped; the build refuses to write one.
 */
declare const __BUILD_ID__: string | undefined;

/** The build the running process loaded: a build id, or `source` outside a bundle. */
export const BUILD_ID: string = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'source';
