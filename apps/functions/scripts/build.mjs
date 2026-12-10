import { readFile, rm } from 'node:fs/promises';
import { build } from 'esbuild';
import {
  assertDeclaredAndExternal,
  assertNoInlinedExternals,
  assertRequiresExternals,
  MUST_STAY_EXTERNAL,
  REQUIRED_IN_BUNDLE,
} from './bundle-gate.mjs';

/**
 * Bundle the Functions entry point to a single lib/index.js (ADR-003):
 * workspace hoisting and deploy size must not be able to break deployment,
 * so workspace packages are bundled in, not resolved at runtime.
 *
 * The runtime dependencies are the exception and must stay `external`; the gates
 * below check the artifact that was actually produced, not the config that asked for it.
 *
 * P4R-04: `firebase-admin` has no importer since ADR-006 removed the recovery callable, so
 * it is checked as *declared and externalised* (manifest + this array) instead of as a
 * require in the output. Phase 5 restores the artifact half when ingestion imports it.
 */
const manifest = JSON.parse(await readFile('package.json', 'utf8'));

const shared = {
  entryPoints: ['src/index.ts'],
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  sourcemap: true,
  // Inline on purpose: src/deploy.test.ts reads this array to pin it against the manifest.
  external: ['firebase-functions', 'firebase-admin'],
  logLevel: 'info',
  metafile: true,
};

await rm('lib', { recursive: true, force: true });
const result = await build({ ...shared, outfile: 'lib/index.js' });

const bundledInputs = Object.keys(result.metafile?.inputs ?? {});
assertNoInlinedExternals(bundledInputs, MUST_STAY_EXTERNAL);
assertDeclaredAndExternal(manifest.dependencies ?? {}, shared.external, MUST_STAY_EXTERNAL);
assertRequiresExternals(await readFile('lib/index.js', 'utf8'), REQUIRED_IN_BUNDLE);
