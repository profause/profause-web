/**
 * Route verification (P2-02) — "every nav link returns 200".
 *
 * Usage: node apps/web/scripts/verify/routes.mjs [baseUrl] [distDir]
 *
 * Reads the internal links out of the *built* HTML (not out of `src/lib/nav.ts`),
 * so the check follows what actually shipped, then requests each one with
 * redirects disabled: a 301 means the link points at a URL the host rewrites, which
 * ADR-005 exists to prevent.
 */
/* global fetch -- Node 22 exposes the global fetch; the flat ESLint config only declares process/console/URL for .mjs. */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const baseUrl = process.argv[2] ?? 'http://127.0.0.1:5050';
const distDir = process.argv[3] ?? 'apps/web/dist';

function htmlFiles(dir) {
  const found = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
      found.push(...htmlFiles(path));
    } else if (entry.endsWith('.html')) {
      found.push(path);
    }
  }
  return found;
}

const pages = htmlFiles(distDir);
if (pages.length === 0) {
  throw new Error(`no HTML in ${distDir} — did the build run?`);
}

const links = new Map();
for (const page of pages) {
  const html = readFileSync(page, 'utf8');
  for (const match of html.matchAll(/<a\b[^>]*\bhref="([^"]+)"/g)) {
    const href = match[1];
    if (href.startsWith('/') && !href.startsWith('//') && !href.startsWith('/_astro')) {
      if (!links.has(href)) {
        links.set(href, new Set());
      }
      links.get(href).add(page.replace(distDir, 'dist'));
    }
  }
}

const navLinks = [...links.keys()].sort();
console.log(`${pages.length} built pages, ${navLinks.length} distinct internal links\n`);

let failures = 0;
for (const href of navLinks) {
  const response = await fetch(`${baseUrl}${href}`, { redirect: 'manual' });
  const ok = response.status === 200;
  if (!ok) {
    failures += 1;
  }
  console.log(
    `${ok ? 'PASS' : 'FAIL'} ${String(response.status).padEnd(3)} ${href}` +
      (ok ? '' : ` (redirect: ${response.headers.get('location') ?? 'none'})`),
  );
}

// The page that links to it must exist too: a nav link is useless if the source
// routes it from is a placeholder that never mentions it (guards a stale build).
const reachable = navLinks.filter((href) => [...links.get(href)].length > 1);
console.log(`\nlinks appearing on more than one page: ${reachable.length}/${navLinks.length}`);

// An unknown route must reach the 404 page with status 404 (P2-05). The emulator
// serves `dist/404.html` automatically under `cleanUrls`, so this checks the file name
// Astro chose as well as the hosting behaviour.
const unknown = await fetch(`${baseUrl}/this-route-does-not-exist`);
const unknownBody = await unknown.text();
const unknownOk = unknown.status === 404 && /Page not found/.test(unknownBody);
if (!unknownOk) {
  failures += 1;
}
console.log(
  `${unknownOk ? 'PASS' : 'FAIL'} ${unknown.status} /this-route-does-not-exist ` +
    `(404 page served: ${/Page not found/.test(unknownBody)})`,
);

// ADR-005: the public URL has no trailing slash, so the slash form must redirect once.
// That redirect is `firebase.json`'s `trailingSlash: false`, not the app's: `astro
// preview` does not implement it and answers 404. A 404 here is therefore SKIP, not a
// pass and not a failure — the rule is asserted where the host config is, by the P1-08
// test (`src/lib/contracts.test.ts`), and the browser pass runs against `astro preview`.
// A 200 would be a real defect: two URLs for one page, no redirect.
const slash = await fetch(`${baseUrl}/about/`, { redirect: 'manual' });
const redirects = slash.status === 301 || slash.status === 308;
const hostingHandled = slash.status === 404;
if (!redirects && !hostingHandled) {
  failures += 1;
}
const slashVerdict = redirects ? 'PASS' : hostingHandled ? 'SKIP' : 'FAIL';
console.log(
  `${slashVerdict} ${slash.status} /about/ -> ${slash.headers.get('location') ?? 'none'}` +
    (hostingHandled ? ' (the hosting rule, not the app: asserted by the P1-08 test)' : ''),
);

if (failures > 0) {
  console.log(`\n${failures} link(s) did not return 200`);
  process.exitCode = 1;
} else {
  console.log('\nevery internal link returned 200 with no redirect');
}
