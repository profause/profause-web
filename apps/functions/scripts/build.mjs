import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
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
 *
 * P4R-04/F17: the bundle also carries a build id, because the Functions emulator loads a
 * function's bundle at that instance's *first invocation* and never reloads it. Without an
 * id, a suite run after a rebuild describes code nobody is serving (F17).
 */
const manifest = JSON.parse(await readFile('package.json', 'utf8'));

/**
 * Every file whose content ends up in the served bundle, in a stable order so the id does
 * not depend on filesystem enumeration (F17). `scripts/` is deliberately outside the hash:
 * the id identifies the code the runtime serves, and including the build config would make
 * the id change when this derivation changes — exactly when a reader is comparing two ids.
 */
async function sourceFiles(dir = 'src') {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries.sort((left, right) => (left.name < right.name ? -1 : 1))) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await sourceFiles(path)));
    } else {
      files.push(path);
    }
  }
  return files;
}

/** sha256 over `src/**` and `package.json`, truncated to 16 hex characters. */
async function computeBuildId() {
  const hash = createHash('sha256');
  for (const file of [...(await sourceFiles()), 'package.json']) {
    hash.update(file.split('\\').join('/'));
    hash.update('\0');
    hash.update(await readFile(file));
    hash.update('\0');
  }
  return hash.digest('hex').slice(0, 16);
}

/**
 * A bundle without the id would report `source` from `health`, and a stale-bundle check
 * that compares two ids cannot tell "no id" from "the same id" — so the build refuses it
 * here rather than leaving the emulator suite to explain it later.
 */
function assertBuildIdEmbedded(bundleSource, buildId) {
  if (!bundleSource.includes(buildId)) {
    throw new Error(
      `lib/index.js does not embed the build id ${buildId}: scripts/build.mjs must pass ` +
        '`define: { __BUILD_ID__: … }` so a served bundle can identify itself (F17).',
    );
  }
}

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
const buildId = await computeBuildId();
const result = await build({
  ...shared,
  define: { __BUILD_ID__: JSON.stringify(buildId) },
  outfile: 'lib/index.js',
});

const bundledInputs = Object.keys(result.metafile?.inputs ?? {});
assertNoInlinedExternals(bundledInputs, MUST_STAY_EXTERNAL);
assertDeclaredAndExternal(manifest.dependencies ?? {}, shared.external, MUST_STAY_EXTERNAL);
const bundleSource = await readFile('lib/index.js', 'utf8');
assertRequiresExternals(bundleSource, REQUIRED_IN_BUNDLE);
assertBuildIdEmbedded(bundleSource, buildId);

// Written next to the artefact, not into `src`, because it describes this bundle and
// nothing in the source tree may depend on a generated file. `builtAt` is metadata: the id
// itself is content-derived, so rebuilding unchanged sources does not look like a new build
// to `tests/functions/build-id-emulator.test.ts`.
await writeFile(
  'lib/build-id.json',
  `${JSON.stringify(
    {
      buildId,
      bundleBytes: Buffer.byteLength(bundleSource),
      builtAt: new Date().toISOString(),
    },
    null,
    2,
  )}\n`,
);
console.log(`built lib/index.js — build ${buildId} (${Buffer.byteLength(bundleSource)} bytes)`);
