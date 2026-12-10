import { rm } from 'node:fs/promises';
import { build } from 'esbuild';

/**
 * Bundle the Functions entry point to a single lib/index.js (ADR-003):
 * workspace hoisting and deploy size must not be able to break deployment,
 * so workspace packages are bundled in, not resolved at runtime.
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
};

await rm('lib', { recursive: true, force: true });
await build({ ...shared, outfile: 'lib/index.js' });
