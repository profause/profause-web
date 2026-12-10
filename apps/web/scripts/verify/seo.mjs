/**
 * SEO verification (P2-08) against the hosting emulator.
 *
 * Usage: node apps/web/scripts/verify/seo.mjs [baseUrl]
 *
 * The static half of P2-08 lives in `build.mjs` (canonicals, sitemap membership,
 * JSON-LD, unique titles). This is the half that needs the host: every canonical and
 * `og:url` in the built HTML must answer 200 with no redirect — the property the
 * criterion is actually about — and the sitemap and Open Graph image must resolve at
 * the URLs the pages point at.
 */
/* global fetch */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const baseUrl = process.argv[2] ?? 'http://127.0.0.1:5050';
const distDir = 'apps/web/dist';
import { SITE_ORIGIN as SITE } from './site.mjs';

function walk(dir, predicate = () => true) {
  const found = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
      found.push(...walk(path, predicate));
    } else if (predicate(entry)) {
      found.push(path);
    }
  }
  return found;
}

const pages = walk(distDir, (name) => name.endsWith('.html'));
const urls = new Map();
for (const page of pages) {
  const html = readFileSync(page, 'utf8');
  const route = `/${relative(distDir, page)
    .replace(/index\.html$/, '')
    .replace(/\/$/, '')}`;
  urls.set(route === '/' ? '/' : route, {
    canonical: /<link rel="canonical" href="([^"]+)"/.exec(html)?.[1],
    ogUrl: /<meta property="og:url" content="([^"]+)"/.exec(html)?.[1],
    ogImage: /<meta property="og:image" content="([^"]+)"/.exec(html)?.[1],
  });
}

let failures = 0;
function check(name, ok, detail = '') {
  if (!ok) {
    failures += 1;
  }
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail === '' ? '' : ` — ${detail}`}`);
}

/** Resolve a canonical back to the local server and require 200 with no redirect. */
async function resolveLocally(absoluteUrl) {
  if (absoluteUrl === undefined) {
    return { ok: false, detail: 'missing' };
  }
  if (!absoluteUrl.startsWith(SITE)) {
    return { ok: false, detail: `not on ${SITE}: ${absoluteUrl}` };
  }
  const path = absoluteUrl.slice(SITE.length) || '/';
  const response = await fetch(`${baseUrl}${path}`, { redirect: 'manual' });
  return { ok: response.status === 200, detail: `${path} → ${response.status}` };
}

for (const [route, data] of urls) {
  if (securityNoindex(data)) {
    continue;
  }
  const canonical = await resolveLocally(data.canonical);
  check(`${route}: canonical resolves with 200 and no redirect`, canonical.ok, canonical.detail);
  if (data.ogUrl !== undefined) {
    const og = await resolveLocally(data.ogUrl);
    check(`${route}: og:url resolves with 200 and no redirect`, og.ok, og.detail);
  }
}

function securityNoindex(data) {
  // The 404 page deliberately emits neither, which `build.mjs` asserts separately.
  return data.canonical === undefined;
}

// The sitemap, robots.txt and the Open Graph image, at the URL the site publishes.
const index = await fetch(`${baseUrl}/sitemap-index.xml`);
const indexBody = await index.text();
check('sitemap-index.xml resolves', index.status === 200, String(index.status));
const sitemapLocations = [...indexBody.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
check(
  'sitemap-index names at least one sitemap',
  sitemapLocations.length > 0,
  sitemapLocations.join(', '),
);

let sitemapEntries = 0;
for (const location of sitemapLocations) {
  const response = await fetch(`${baseUrl}${location.slice(SITE.length)}`);
  const body = await response.text();
  const entries = [...body.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
  sitemapEntries += entries.length;
  check(
    `${location.slice(SITE.length)} resolves`,
    response.status === 200,
    String(response.status),
  );
  // Every listed URL must answer 200 from the host, not just look right.
  for (const entry of entries) {
    const page = await fetch(`${baseUrl}${entry.slice(SITE.length)}`, { redirect: 'manual' });
    if (page.status !== 200) {
      check(`sitemap entry ${entry.slice(SITE.length)} resolves`, false, String(page.status));
    }
  }
}
check('the sitemap lists routes', sitemapEntries > 0, `${sitemapEntries} entries`);

const robots = await fetch(`${baseUrl}/robots.txt`);
const robotsBody = await robots.text();
check('robots.txt resolves', robots.status === 200, String(robots.status));
const declaredSitemap = /Sitemap:\s*(\S+)/.exec(robotsBody)?.[1];
check(
  'robots.txt points at a sitemap that exists',
  declaredSitemap !== undefined &&
    (await fetch(`${baseUrl}${declaredSitemap.slice(SITE.length)}`)).status === 200,
  declaredSitemap ?? 'missing',
);

const ogImage = [...urls.values()].find((data) => data.ogImage !== undefined)?.ogImage;
const imageResponse =
  ogImage === undefined ? undefined : await fetch(`${baseUrl}${ogImage.slice(SITE.length)}`);
const imageType = imageResponse?.headers.get('content-type') ?? '';
check(
  'the Open Graph image resolves as a PNG',
  imageResponse?.status === 200 && imageType.startsWith('image/png'),
  `${ogImage} → ${imageResponse?.status} ${imageType}`,
);

console.log(failures === 0 ? '\nall SEO checks passed' : `\n${failures} SEO check(s) failed`);
if (failures > 0) {
  process.exitCode = 1;
}
