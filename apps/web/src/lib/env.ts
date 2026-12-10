/**
 * Browser environment contract — docs/ARCHITECTURE.md §6.
 *
 * The public site is statically generated and reads git at build time: with no
 * authentication and no Firebase web SDK there is no browser configuration at all
 * (ADR-006), so this list is empty **on purpose**, and `env.example.test.ts` asserts it
 * so that a `PUBLIC_*` key coming back fails a test rather than a review.
 *
 * Nothing reads this module in production. `env.example.test.ts` is its only consumer:
 * no page, island, build script or config imports it, so a reader who takes it for live
 * configuration is looking at the trap the empty list exists to prevent.
 *
 * It is a list and not a schema for a reason worth keeping: an empty zod object still
 * answers `success: true` while stripping every key, so a `schema.parse(import.meta.env)`
 * written by a later lane would validate nothing and look like it had. Nothing reads a
 * schema here, and ADR-006's rule is that what is deleted stays deleted — there is no
 * parse surface left to call by mistake.
 */
export const publicEnvKeys: ReadonlyArray<string> = [];
