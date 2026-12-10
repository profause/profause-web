import { readFile, rm } from 'node:fs/promises';
import { build } from 'esbuild';
import {
  assertNoInlinedExternals,
  assertRequiresExternals,
  MUST_STAY_EXTERNAL,
} from './bundle-gate.mjs';

/**
 * Bundle the Functions entry point to a single lib/index.js (ADR-003):
 * workspace hoisting and deploy size must not be able to break deployment,
 * so workspace packages are bundled in, not resolved at runtime.
 *
 * The two runtime dependencies are the exception and must stay `external`; the gates
 * below check the artifact that was actually produced, not the config that asked for it.
 */
const shared = {
  entryPoints: ['src/index.ts'],
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  sourcemap: true,
  external: ['firebase-functions', 'firebase-admin'],
  logLevel: 'info',
  metafile: true,
};

await rm('lib', { recursive: true, force: true });
const result = await build({ ...shared, outfile: 'lib/index.js' });

const bundledInputs = Object.keys(result.metafile?.inputs ?? {});
assertNoInlinedExternals(bundledInputs, MUST_STAY_EXTERNAL);
assertRequiresExternals(await readFile('lib/index.js', 'utf8'), MUST_STAY_EXTERNAL);
