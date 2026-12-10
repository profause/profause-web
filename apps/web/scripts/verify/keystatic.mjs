/**
 * The Keystatic guard, asserted on the artefact (P3-04).
 *
 * The editor is a dev-only integration: `astro.config.mjs` registers `keystatic()` and
 * `@astrojs/react` only when the CLI command is `dev`, so a production build compiles
 * no React island and emits no admin. This module is how that claim is checked rather
 * than trusted — and it exists separately from `build.mjs` so the gate's main file gains
 * an import and a call and nothing else.
 *
 * Three assertions, each about a different way the editor could leak:
 *
 * 1. **No `dist/keystatic` route.** An emitted admin page is the failure; the route does
 *    not exist in a production build, so its presence means the guard stopped working.
 * 2. **No `/keystatic` in the built sitemap.** A sitemap entry is an invitation to index
 *    a page that must not be indexable, and it is a separate fact from the route: the
 *    filter in `astro.config.mjs` is what keeps it out, so both halves are asserted.
 * 3. **No emitted file under `dist/` mentions `keystatic`.** The route and the sitemap
 *    would both be clean if a React bundle were emitted without being routed — a
 *    client-side asset is enough to ship the editor's code to every visitor. This reads
 *    every emitted file, so a stray chunk or a sourcemap carrying the string fails here.
 *
 * Measured control: removing `command === 'dev'` from `astro.config.mjs` fails 1 and 3
 * (route + emitted assets), and adding the route back to the sitemap filter fails 2.
 * The three are separate for that reason — one breakage, one named assertion.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/** Every file under `dir`, recursively. Symlinks are not followed. */
function walk(dir) {
  const found = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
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

  // 3. Any emitted file carrying the string. This is the assertion that catches a React
  // bundle emitted without a route, which is the shape a mis-registered renderer takes.
  const offenders = [];
  if (existsSync(distDir)) {
    for (const file of walk(distDir)) {
      // Text-ish outputs only: a binary asset cannot carry the string in a form a
      // browser executes, and reading a 10 MB font for it would slow the gate for
      // nothing. Everything Astro emits with code in it is one of these.
      if (!/\.(html|js|mjs|css|json|map|xml|txt)$/.test(file)) continue;
      if (readFileSync(file, 'utf8').includes('keystatic')) offenders.push(relative(distDir, file));
    }
  }
  check(
    'no emitted file under dist/ mentions keystatic',
    offenders.length === 0,
    offenders.length > 0
      ? `found in ${offenders.join(', ')}`
      : 'no emitted file contains the string',
  );

  return failures;
}
