/**
 * Browser verification (P2-09) — axe, keyboard, responsive behaviour, theme and links,
 * against a real browser and the built site, from one command.
 *
 * Usage: npm -w apps/web run check:browser [-- /route ...]
 *
 * The five scripts under `scripts/verify/` each need a served site and a browser; run
 * on their own they are a checklist someone has to remember and wire by hand, and the
 * tooling they need lived outside every manifest until P3-02 added it as
 * `devDependencies`. This orchestrator builds, serves `dist` on a free port, waits for
 * it to answer, runs all five against every route the build emitted, and stops the
 * server in a `finally`.
 *
 * `verify` stays hermetic: no browser runs there. This is the separate pass.
 *
 * The globals below are Node's, which the flat ESLint config only declares for
 * `process`/`console`/`URL` in `.mjs` files.
 */
/* global fetch, AbortSignal, setTimeout -- Node 22+ globals */
import { spawn, spawnSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const webDir = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const verifyDir = join(webDir, 'scripts', 'verify');
const distDir = join(webDir, 'dist');
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const PORT = 5599;
/** `localhost`, not `127.0.0.1`: astro preview binds the name, and the IPv4
 * literal does not answer against an IPv6-only bind (measured: 000 vs 200). */
const baseUrl = `http://localhost:${PORT}`;

/** Every route the build emitted, as a path hosting would serve it. */
function routesFromBuild(dir, prefix = '') {
  const found = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
      found.push(...routesFromBuild(path, `${prefix}/${entry}`));
    } else if (entry === 'index.html') {
      found.push(prefix === '' ? '/' : prefix);
    }
  }
  return found.sort();
}

const explicitRoutes = process.argv.slice(2);
const routes = explicitRoutes.length > 0 ? explicitRoutes : routesFromBuild(distDir);
if (routes.length === 0) {
  console.error(`no HTML in ${distDir} — run the build first`);
  process.exit(1);
}

// Each script's own argv contract, not a common one: `responsive` takes an output
// directory before its routes, `keyboard` sweeps the site itself, and `theme` toggles
// between the current route and one other. Passing a route uniformly produced
// `EROFS //home-320.png` — the route landed in `responsive`'s outDir slot.
const outDir = join(tmpdir(), 'profause-browser-checks');
const scripts = [
  { name: 'a11y', args: (context) => context.routes },
  { name: 'keyboard', args: () => [] },
  { name: 'search', args: () => [] },
  { name: 'responsive', args: (context) => [context.outDir, ...context.routes] },
  { name: 'theme', args: (context) => [context.routes.find((route) => route !== '/') ?? '/'] },
];

let failures = 0;
// `detached` so the whole tree (npm → astro) can be signalled: killing the npm wrapper
// alone leaves the preview server holding the port, and the next run then measures
// whatever is already listening.
const server = spawn(npm, ['run', 'preview', '--silent', '--', '--port', String(PORT)], {
  cwd: webDir,
  stdio: ['ignore', 'pipe', 'pipe'],
  detached: true,
});
let serverOutput = '';
server.stdout.on('data', (chunk) => {
  serverOutput += chunk;
});
server.stderr.on('data', (chunk) => {
  serverOutput += chunk;
});

async function waitForServer(timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(baseUrl, { signal: AbortSignal.timeout(2000) });
      if (response.ok) return true;
    } catch {
      // not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
}

async function portAnswers() {
  try {
    await fetch(baseUrl, { signal: AbortSignal.timeout(1000) });
    return true;
  } catch {
    return false;
  }
}

try {
  if (await portAnswers()) {
    console.log(`FAIL ${baseUrl} already answers — a previous run left a server behind`);
    console.log(`  Stop it and re-run: lsof -ti:${PORT} | xargs kill`);
    process.exit(1);
  }
  if (!(await waitForServer())) {
    console.log(`FAIL preview server did not answer on ${baseUrl} within 60s`);
    console.log(serverOutput.split('\n').slice(-10).join('\n'));
    process.exit(1);
  }
  console.log(`${baseUrl} serving ${routes.length} routes\n`);

  for (const script of scripts) {
    console.log(`--- ${script.name} ---`);
    const result = spawnSync(
      process.execPath,
      [join(verifyDir, `${script.name}.mjs`), baseUrl, ...script.args({ routes, outDir })],
      { encoding: 'utf8' },
    );
    console.log(`${result.stdout ?? ''}${result.stderr ?? ''}`.trimEnd());
    if (result.status !== 0) {
      failures += 1;
      console.log(`FAIL ${script.name}`);
    }
  }

  console.log('--- routes ---');
  const routeCheck = spawnSync(
    process.execPath,
    [join(verifyDir, 'routes.mjs'), baseUrl, distDir],
    {
      encoding: 'utf8',
    },
  );
  console.log(`${routeCheck.stdout ?? ''}${routeCheck.stderr ?? ''}`.trimEnd());
  if (routeCheck.status !== 0) {
    failures += 1;
    console.log('FAIL routes');
  }
} finally {
  try {
    process.kill(-server.pid, 'SIGTERM');
  } catch {
    server.kill('SIGTERM');
  }
}

console.log(failures === 0 ? '\nbrowser checks passed' : `\n${failures} browser check(s) failed`);
if (failures > 0) {
  process.exitCode = 1;
}
