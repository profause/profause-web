/**
 * The Keystatic guard, asserted on the artefact (P3-04).
 *
 * The editor is a dev-only integration: `astro.config.mjs` registers `keystatic()` and
 * `@astrojs/react` only when the CLI command is `dev`, so a production build compiles
 * no React island and emits no admin. This module is how that claim is checked rather
 * than trusted — and it exists separately from `build.mjs` so the gate's main file gains
 * an import and a call and nothing else.
 *
 * Running this file directly does nothing: it exports `keystaticChecks(distDir)` and has
 * no entry point, so `node scripts/verify/keystatic.mjs` prints nothing and exits 0. The
 * runner is `build.mjs`; to probe the assertions, import the function and pass it a
 * `dist/` rather than reading that silence as a pass.
 *
 * Three assertions, each about a different way the editor could leak:
 *
 * 1. **No `dist/keystatic` route.** An emitted admin page is the failure; the route does
 *    not exist in a production build, so its presence means the guard stopped working.
 * 2. **No `/keystatic` in the built sitemap.** A sitemap entry is an invitation to index
 *    a page that must not be indexable, and it is a separate fact from the route: the
 *    filter in `astro.config.mjs` is what keeps it out, so both halves are asserted.
 * 3. **No emitted *code* mentions `keystatic`.** The route and the sitemap would both be
 *    clean if a React bundle were emitted without being routed — a client-side asset is
 *    enough to ship the editor's code to every visitor. Scoped to code on purpose
 *    (`_astro/**`, `*.js`, `*.mjs`, `*.css`, `*.map`, matched case-insensitively): an
 *    article that discusses the editor is prose a reader is meant to see, it lands in the
 *    HTML and in `search-index.json`, and a gate that reds on it punishes content (F35).
 *    The route and the sitemap are assertions 1 and 2's job, so nothing is lost by
 *    narrowing this one.
 *
 * **Measured behaviour, and why the assertions are proven by injection rather than by
 * removing the guard:** replacing `command === 'dev'` with `true` in `astro.config.mjs`
 * does not emit a leaky build — `astro build` exits 1 with `[NoAdapterInstalled] Cannot
 * use server-rendered pages without an adapter`, because `keystatic()` injects SSR API
 * routes into a static build, and no `dist/` is written at all. So the build is the
 * guard's first line and these three assertions are the second, for the day a
 * static-capable Keystatic makes the leak buildable. They are proven by injecting what
 * they look for: an emitted `dist/keystatic/` fails 1, a `<loc>` appended to the sitemap
 * fails 2, and a chunk or sitemap carrying the string fails 3 (measured: 5 failed, exit
 * 1; restored: 5 passed, exit 0). The three are separate for that reason — one
 * breakage, one named assertion.
 */
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * Every file under `dir`, recursively. Symlinks are neither followed nor read, which is
 * why this uses `lstatSync`: `statSync` resolves the link, so a link to a directory was
 * walked as one and a self-referential link recursed until the stack ran out (F37).
 */
function walk(dir) {
  const found = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    const stats = lstatSync(path);
    if (stats.isSymbolicLink()) continue;
    if (stats.isDirectory()) {
      found.push(...walk(path));
    } else {
      found.push(path);
    }
  }
  return found;
}

/**
 * Run the three assertions over a built `dist/` and return the number that failed.
 *
 * Exported as one function and wired from `build.mjs` in two lines, so a concurrent
 * edit to the gate's main file cannot drop the editor checks in a conflict nobody
 * reads. Prints in the gate's own format (`PASS`/`FAIL` plus one line of detail).
 */
export function keystaticChecks(distDir) {
  let failures = 0;
  const check = (name, ok, detail = '') => {
    if (!ok) failures += 1;
    console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail === '' ? '' : ` — ${detail}`}`);
  };

  // 1. The route itself. `dist/keystatic/index.html`, or a file route if the build
  // format ever changes: either is a leak, so the check looks for the directory.
  const routeDir = join(distDir, 'keystatic');
  check(
    'no dist/keystatic route exists',
    !existsSync(routeDir),
    existsSync(routeDir)
      ? `${relative(distDir, routeDir)}/ was emitted`
      : 'absent, as a production build must be',
  );

  // 2. The sitemap. Read from the emitted XML rather than from the config, so the
  // assertion is about what a crawler receives.
  const sitemapFiles = existsSync(distDir)
    ? walk(distDir).filter((file) => /^sitemap.*\.xml$/.test(file.slice(file.lastIndexOf('/') + 1)))
    : [];
  const listed = [];
  for (const file of sitemapFiles) {
    const xml = readFileSync(file, 'utf8');
    for (const match of xml.matchAll(/<loc>([^<]+)<\/loc>/g)) {
      if (new URL(match[1]).pathname.startsWith('/keystatic')) listed.push(match[1]);
    }
  }
  check(
    'the sitemap lists no /keystatic route',
    listed.length === 0,
    listed.length > 0
      ? `found ${listed.join(', ')}`
      : `${sitemapFiles.length} sitemap file(s), no /keystatic entry`,
  );

  // 3. Emitted *code* carrying the string. This is the assertion that catches a React
  // bundle emitted without a route, which is the shape a mis-registered renderer takes.
  // Scoped to code, and case-insensitive: a bundle names the package in lower case, so a
  // match is a signal either way, while an article's prose about the editor is content —
  // it used to fail this check through `search-index.json` (F35).
  const offenders = [];
  if (existsSync(distDir)) {
    for (const file of walk(distDir)) {
      const relativePath = relative(distDir, file).split('\\').join('/');
      const isCode = relativePath.startsWith('_astro/') || /\.(js|mjs|css|map)$/.test(relativePath);
      // Code only: a binary asset cannot carry the string in a form a browser executes,
      // and reading a 10 MB font for it would slow the gate for nothing.
      if (!isCode) continue;
      if (/keystatic/i.test(readFileSync(file, 'utf8'))) offenders.push(relativePath);
    }
  }
  check(
    'no emitted code mentions keystatic',
    offenders.length === 0,
    offenders.length > 0
      ? `found in ${offenders.join(', ')}`
      : 'no emitted chunk, script, stylesheet or sourcemap contains the string',
  );

  return failures;
}
