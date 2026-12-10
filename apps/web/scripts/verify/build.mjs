/**
 * Built-output verification (P2-05, P2-06, P2-08).
 *
 * Usage: node apps/web/scripts/verify/build.mjs [distDir] [contentDir]
 *
 * Run it from the repository root: the defaults are repo-relative, so a run from
 * `apps/web` resolves them to `apps/web/apps/web/dist` and finds nothing — today an
 * uncaught `ENOENT` with no assertion text, and a named `FAIL` once F31's guard lands.
 * When a control fails without a `FAIL` line naming an assertion, check that the
 * harness found the artefact before reading the exit code.
 *
 * Checks the artifacts, not the source: what was built must match what the content
 * files say is publishable, and what it says about itself must be consistent.
 *
 *   1. every non-draft entry has a page, and no draft entry has one;
 *   2. draft titles appear on no index page;
 *   3. article tables of contents only link to ids that exist in the page;
 *   4. every page has a `<title>` and a description, and no two pages share either;
 *   5. article pages carry the metadata the criterion asks for (date, author).
 *
 * The draft filter is exercised by the negative control in the Phase 2 report: with a
 * temporary draft entry in the collection and the filter removed from
 * `getStaticPaths`, check 1 fails and names the page that should not exist.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { keystaticChecks } from './keystatic.mjs';
import { scriptScopeChecks } from './script-scope.mjs';
import { SITE_ORIGIN } from './site.mjs';

const distDir = process.argv[2] ?? 'apps/web/dist';
const contentDir = process.argv[3] ?? 'apps/web/src/content';

let failures = 0;
function check(name, ok, detail = '') {
  if (!ok) {
    failures += 1;
  }
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail === '' ? '' : ` — ${detail}`}`);
}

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

/**
 * A frontmatter list, in both spellings the collection uses: `tags: [a, b]` on one line
 * and a `- a` block under the key. Anything else yields `[]`, which reads as "this
 * entry carries no term" — the assertion that every tagged article is reachable is what
 * notices if that ever stops describing the content.
 */
function readList(frontmatter, key) {
  const flow = new RegExp(`^\\s*${key}:\\s*\\[(.*?)\\]`, 'm').exec(frontmatter);
  if (flow !== null) {
    return flow[1]
      .split(',')
      .map((item) => item.trim().replace(/^['"]|['"]$/g, ''))
      .filter((item) => item !== '');
  }
  const block = new RegExp(`^\\s*${key}:\\s*\\r?\\n((?:\\s*-[^\\n]*\\r?\\n?)+)`, 'm').exec(
    frontmatter,
  );
  if (block !== null) {
    return [...block[1].matchAll(/-[ \t]*(.+?)[ \t]*$/gm)].map((match) =>
      match[1].replace(/^['"]|['"]$/g, ''),
    );
  }
  return [];
}

/** `draft: true`, `draft: false` and "absent" (schema default is true) from frontmatter. */
function readEntries(collection) {
  const dir = join(contentDir, collection);
  const files = walk(dir, (name) => name.endsWith('.md') || name.endsWith('.mdx'));
  return files.map((file) => {
    const text = readFileSync(file, 'utf8');
    const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? '';
    const draftMatch = /^\s*draft:\s*(true|false)\s*$/m.exec(frontmatter);
    const titleMatch = /^\s*title:\s*['"]?(.+?)['"]?\s*$/m.exec(frontmatter);
    const categoryMatch = /^\s*category:\s*['"]?(.*?)['"]?\s*$/m.exec(frontmatter);
    const id = relative(dir, file).replace(/\.(md|mdx)$/, '');
    return {
      id,
      file: relative(process.cwd(), file),
      // Absent means draft: the schema defaults `draft` to true, so a file that
      // forgets the field must not be treated as published here either.
      draft: draftMatch === null ? true : draftMatch[1] === 'true',
      title: titleMatch?.[1] ?? '',
      // The two fields a term page is generated from. Read from the file, like `draft`
      // above, so the routes are judged against the content and not against a list.
      tags: readList(frontmatter, 'tags'),
      category: categoryMatch?.[1] ?? '',
    };
  });
}

const PAGES = {
  blog: 'blog',
  projects: 'projects',
};

// F31: run from the wrong directory, the first `walk` throws `ENOENT` and the process
// exits 1 with no verdict line at all — the same exit code a failed assertion gives, so a
// control run from `apps/web` reads as "the control bit" when in fact the harness never
// found the artefact. One named FAIL, then stop: nothing below can be measured without
// `dist/`, and a later exit 1 stays readable.
const distExists = existsSync(distDir);
check('the artefact directory exists', distExists, resolve(distDir));
if (!distExists) {
  process.exit(1);
}

// The page universe is every emitted `.html` file, in any case. It used to be
// `name === 'index.html' || name === '404.html'`: exact case, so `INDEX.HTML` was the same
// page to the server and to a browser while every page-level check below (title and
// description uniqueness, canonical and OG, JSON-LD, sitemap coverage, robots) walked past
// it — and a stray `PROBE.HTML` was not even counted (F53). A page the route table cannot
// name is exactly what a gate about routes should report.
const STATUS_PAGE = /^404\.html$/i;
const builtPages = walk(distDir, (name) => /\.html$/i.test(name)).map((path) =>
  relative(distDir, path),
);

const routeOf = (page) => {
  const route = page.replace(/index\.html$/i, '').replace(/\/$/, '');
  return route === '' ? '/' : `/${route}`;
};

// A status page is served by file name, not by route: `404.html` is not `/404`.
const pageRoutes = builtPages.filter((page) => !STATUS_PAGE.test(page)).map(routeOf);

// Route → the page the build actually emitted for it. Reconstructing `${route}/index.html`
// read nothing for a page whose file is `INDEX.HTML`, which is the half of F53 a sweep alone
// does not close: the page would be counted and then read as an empty string.
const pageFile = new Map(
  builtPages.filter((page) => !STATUS_PAGE.test(page)).map((page) => [routeOf(page), page]),
);
const indexHtml = new Map(
  builtPages.map((page) => [page, readFileSync(join(distDir, page), 'utf8')]),
);

console.log(`${builtPages.length} built pages, ${contentDir} as the content source\n`);

// 1. Draft fidelity, both directions.
for (const [collection, route] of Object.entries(PAGES)) {
  const entries = readEntries(collection);
  const published = entries.filter((entry) => !entry.draft);
  const drafts = entries.filter((entry) => entry.draft);
  const builtIds = builtPages
    .filter((page) => page.startsWith(`${route}/`) && !pageFile.get(`/${route}`).includes(page))
    .map((page) => page.slice(route.length + 1).replace(/\/index\.html$/i, ''));
  // The entry that is missing is named, not only counted: "3 expected, 2 built" sends
  // the reader back to the content directory to find out which one.
  const missing = published
    .filter((entry) => !builtIds.includes(entry.id))
    .map((entry) => `${collection}/${entry.id}`);
  const present = published.filter((entry) => builtIds.includes(entry.id)).map((entry) => entry.id);

  check(
    `${collection}: every published entry has a page (${published.length})`,
    published.length > 0 && missing.length === 0,
    // The count and the detail describe the same set: naming every built id, drafts
    // included if the filter leaked, made "(3)" sit above a list of four.
    missing.length > 0
      ? `missing: ${missing.join(', ')}`
      : `with a page: ${present.join(', ') || 'none'}`,
  );
  const draftPages = drafts.filter((entry) => builtIds.includes(entry.id));
  check(
    `${collection}: no draft entry has a page`,
    draftPages.length === 0,
    draftPages.length > 0
      ? `published a draft: ${draftPages.map((entry) => `${collection}/${entry.id}`).join(', ')}`
      : drafts.length === 0
        ? 'no drafts present to test with'
        : `drafts: ${drafts.map((entry) => entry.id).join(', ')}`,
  );

  // 2. Draft titles must not leak into a listing.
  const listingHtml = indexHtml.get(pageFile.get(`/${route}`) ?? '') ?? '';
  const leaked = drafts.filter((entry) => entry.title !== '' && listingHtml.includes(entry.title));
  check(
    `${collection}: no draft title appears on the index`,
    leaked.length === 0,
    leaked.map((entry) => entry.title).join(', '),
  );
}

// 2. TOC anchors resolve.
// Only a blog entry page is an article: `blog/tags/<term>`, `blog/categories/<term>`
// and `blog/page/<n>` also live under `blog/`, and holding them to an article's TOC,
// date and JSON-LD made every new listing route fail a check it was never about.
// Reserved listing prefixes are not article ids, and an id may itself be nested
// (`blog/2026/x`), so the test is by prefix rather than by one path segment.
const NON_ARTICLE_ROUTES = ['blog/tags/', 'blog/categories/', 'blog/page/'];
const isArticlePage = (page) =>
  page.startsWith('blog/') &&
  /\/index\.html$/i.test(page) &&
  page !== pageFile.get('/blog') &&
  !NON_ARTICLE_ROUTES.some((prefix) => page.startsWith(prefix));
const articlePages = builtPages.filter(isArticlePage);
let tocLinksChecked = 0;
for (const page of articlePages) {
  const html = indexHtml.get(page) ?? '';
  const tocSection = /id="toc-heading"([\s\S]*?)<\/nav>/.exec(html)?.[1] ?? '';
  const hrefs = [...tocSection.matchAll(/href="#([^"]+)"/g)].map((match) => match[1]);
  const missing = hrefs.filter((slug) => !html.includes(`id="${slug}"`));
  tocLinksChecked += hrefs.length;
  check(
    `${page}: every TOC link has a target (${hrefs.length})`,
    hrefs.length > 0 && missing.length === 0,
    missing.join(', '),
  );
}
check(
  'at least one TOC was parsed (a pass here must not mean zero links)',
  tocLinksChecked > 0,
  `${tocLinksChecked} links`,
);

// 3. Unique title and description per page.
const titles = new Map();
const descriptions = new Map();
for (const page of builtPages) {
  const html = indexHtml.get(page) ?? '';
  const title = /<title>([\s\S]*?)<\/title>/.exec(html)?.[1] ?? '';
  const description = /<meta name="description" content="([\s\S]*?)"/.exec(html)?.[1] ?? '';
  if (title === '') {
    check(`${page}: has a <title>`, false);
  }
  if (description === '') {
    check(`${page}: has a meta description`, false);
  }
  titles.set(title, [...(titles.get(title) ?? []), page]);
  descriptions.set(description, [...(descriptions.get(description) ?? []), page]);
}
const duplicateTitles = [...titles].filter(([title, pages]) => title !== '' && pages.length > 1);
const duplicateDescriptions = [...descriptions].filter(
  ([description, pages]) => description !== '' && pages.length > 1,
);
check(
  'every page has a unique title',
  duplicateTitles.length === 0,
  duplicateTitles.map(([title, pages]) => `"${title}" on ${pages.join(' + ')}`).join('; '),
);
check(
  'every page has a unique description',
  duplicateDescriptions.length === 0,
  duplicateDescriptions
    .map(([description, pages]) => `"${description.slice(0, 40)}…" on ${pages.join(' + ')}`)
    .join('; '),
);

// 4. Article metadata.
for (const page of articlePages) {
  const html = indexHtml.get(page) ?? '';
  const hasDate = /<time datetime="\d{4}-\d{2}-\d{2}"/.test(html);
  const hasAuthor = /<span>profause<\/span>/.test(html);
  const hasReadingTime = /\d+ min read/.test(html);
  check(
    `${page}: date, author and reading time are present`,
    hasDate && hasAuthor && hasReadingTime,
    `date=${hasDate} author=${hasAuthor} reading=${hasReadingTime}`,
  );
}

// `robots.txt` is an instruction to a crawler, so the canonical checks below read it
// rather than assume which routes are content: a route under a `Disallow:` prefix must
// stay out of the sitemap, and every other page must be in it.
const robotsPath = join(distDir, 'robots.txt');
const robots = existsSync(robotsPath) ? readFileSync(robotsPath, 'utf8') : '';
const disallowed = [...robots.matchAll(/^Disallow:\s*(\S+)\s*$/gm)]
  .map((match) => match[1])
  .filter((path) => path !== '' && path !== '/');

// 5. Canonicals and Open Graph URLs (P2-08). Derived from the file path, so a page
// that emits a wrong URL is caught rather than a page that emits the same wrong one
// after the layout and the check share a bug.
const sitemapFiles = walk(distDir, (name) => /^sitemap.*\.xml$/.test(name));
const sitemapUrls = new Set();
for (const file of sitemapFiles) {
  for (const match of readFileSync(file, 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)) {
    sitemapUrls.add(match[1]);
  }
}
check(
  'a sitemap was emitted',
  sitemapFiles.length > 0,
  sitemapFiles.map((file) => relative(distDir, file)).join(', '),
);
check(
  'the sitemap lists routes (a pass must not mean an empty file)',
  sitemapUrls.size > 0,
  `${sitemapUrls.size} URLs`,
);

/**
 * Pages that are exempt from the sitemap rule below, named so the exemption is a
 * decision rather than an accident of a loop that starts at `index.html`.
 *
 * `404.html` carries `noindex` **and** matches `Disallow: /404`, which is exactly the
 * combination the rule fails — and it is right for a status page: a URL that always
 * answers 404 has no indexing path, so the `Disallow:` line neither helps nor hurts.
 * For a real page the same pair is the one thing worse than either instruction alone,
 * because a disallowed URL is never fetched and its meta is therefore never read.
 * The 404's own assertions are section 6.
 */
for (const route of pageRoutes) {
  const html = indexHtml.get(pageFile.get(route) ?? '') ?? '';
  const canonical = /<link rel="canonical" href="([^"]+)"/.exec(html)?.[1] ?? '';
  const ogUrl = /<meta property="og:url" content="([^"]+)"/.exec(html)?.[1] ?? '';
  const expected = `${SITE_ORIGIN}${route}`;
  check(`${route}: canonical is the served URL`, canonical === expected, canonical || 'missing');
  check(`${route}: og:url matches the canonical`, ogUrl === canonical, ogUrl || 'missing');
  check(`${route}: no canonical ends in .html`, !canonical.endsWith('.html'), canonical);

  // The sitemap instruction is read out of the page, not out of a list of routes: the
  // page says `noindex` or it does not, and that is the half the sitemap must agree
  // with. Deriving it from `robots.txt` alone was wrong in both directions — it demanded
  // that `/search` be listed (a page robots.txt has no reason to disallow) and it would
  // have accepted a listed page whose own meta says "do not index this".
  const robotsMetas = [...html.matchAll(/<meta name="robots" content="([^"]*)"/g)];
  const robotsMeta = robotsMetas[0]?.[1];
  const saysNoindex = robotsMeta !== undefined && /\bnoindex\b/.test(robotsMeta);
  const blocked = disallowed.some((prefix) => route.startsWith(prefix));
  check(
    `${route}: carries at most one robots meta`,
    robotsMetas.length <= 1,
    `${robotsMetas.length} found`,
  );

  if (saysNoindex) {
    check(
      `${route}: a noindex page must not be listed in the sitemap`,
      !sitemapUrls.has(expected),
      `${expected}${sitemapUrls.has(expected) ? ' is listed' : ''}`,
    );
    check(
      `${route}: a noindex page must not be disallowed by robots.txt`,
      !blocked,
      `meta "${robotsMeta}", disallowed by ${disallowed.filter((prefix) => route.startsWith(prefix)).join(', ')}`,
    );
  } else {
    check(
      blocked
        ? `${route}: stays out of the sitemap (robots.txt disallows it)`
        : `${route}: is listed in the sitemap`,
      blocked ? !sitemapUrls.has(expected) : sitemapUrls.has(expected),
      expected,
    );
  }
}

// 6. The 404 page must be indexable-never and canonical-free.
{
  const html = indexHtml.get(builtPages.find((page) => STATUS_PAGE.test(page)) ?? '') ?? '';
  check('404: is marked noindex', /<meta name="robots" content="noindex"/.test(html));
  check('404: emits no canonical', !/<link rel="canonical"/.test(html));
  check('404: is not in the sitemap', ![...sitemapUrls].some((url) => url.endsWith('/404')));
}

// 7. The Open Graph image exists in the build at the URL the pages point at.
{
  const ogImage =
    /<meta property="og:image" content="([^"]+)"/.exec(
      indexHtml.get(pageFile.get('/') ?? '') ?? '',
    )?.[1] ?? '';
  const imageFile = join(distDir, ogImage.replace(`${SITE_ORIGIN}/`, ''));
  check(
    'og:image is an absolute URL on the site origin',
    ogImage === `${SITE_ORIGIN}/og-default.png`,
    ogImage || 'missing',
  );
  check(
    'the og:image file exists in the build',
    (() => {
      try {
        return statSync(imageFile).size > 1000;
      } catch {
        return false;
      }
    })(),
    imageFile,
  );
}

// 8. Article structured data parses and describes an Article.
for (const page of articlePages) {
  const html = indexHtml.get(page) ?? '';
  const raw = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)?.[1] ?? '';
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    parsed = undefined;
    check(`${page}: JSON-LD parses`, false, String(error));
  }
  if (parsed !== undefined) {
    check(
      `${page}: JSON-LD is an Article with a published date and author`,
      parsed['@type'] === 'Article' &&
        typeof parsed.datePublished === 'string' &&
        parsed.author?.name,
      `${parsed['@type']} ${parsed.datePublished}`,
    );
    check(
      `${page}: JSON-LD url matches the canonical`,
      parsed.url === /<link rel="canonical" href="([^"]+)"/.exec(html)?.[1],
      parsed.url,
    );
  }
}

// 9. Structural routes (P3-02). These are not derived from entries — a tag page exists
// because a term does, and `/blog/page/2` exists because the listing needs a second
// page — so the render gate, which judges entry↔page fidelity, cannot see them.
const publishedBlog = readEntries('blog').filter((entry) => !entry.draft);
const taxonomyIndex = pageFile.get('/blog/tags');
check(
  'blog/tags/index.html exists (taxonomy index)',
  taxonomyIndex !== undefined,
  taxonomyIndex ?? 'no page for /blog/tags',
);
const tagPages = builtPages.filter(
  (page) => page.startsWith('blog/tags/') && page !== taxonomyIndex,
);
check(
  `at least one tag page was generated (${tagPages.length})`,
  tagPages.length > 0,
  tagPages.join(', ') || 'none',
);
const categoryPages = builtPages.filter((page) => page.startsWith('blog/categories/'));
check(
  `at least one category page was generated (${categoryPages.length})`,
  categoryPages.length > 0,
  categoryPages.join(', ') || 'none',
);
// Page 2 must exist exactly when the listing does not fit on page 1. The expectation
// is read from the built index — how many published ids it links — rather than from a
// copy of the page size: my first version mirrored `BLOG_PAGE_SIZE` as a second
// constant, and the control showed it passing while disagreeing with the site, because
// a small page size made both sides say "no page 2" when one was needed.
const page1Html = indexHtml.get(pageFile.get('/blog') ?? '') ?? '';
const listedOnPage1 = publishedBlog.filter((entry) =>
  page1Html.includes(`href="/blog/${entry.id}"`),
).length;
const hasPage2 = pageFile.get('/blog/page/2') !== undefined;
const needsPage2 = publishedBlog.length > listedOnPage1;
check(
  `page 1 lists published articles (${listedOnPage1} of ${publishedBlog.length})`,
  listedOnPage1 > 0,
  listedOnPage1 === 0 ? 'the listing links no article' : '',
);
check(
  needsPage2
    ? `blog/page/2 exists (${publishedBlog.length} published, ${listedOnPage1} on page 1)`
    : `blog/page/2 is absent (${publishedBlog.length} published, all on page 1)`,
  needsPage2 === hasPage2,
);

// 10. A term page that exists but lists nothing. Existence alone was not enough: after
// the P3-02 swap the only filter on a tag or category page is the helper's, so a helper
// that returned `[]` would leave every page present, valid and empty — the route checks
// above would stay green. These read the article links out of the built pages and hold
// them against the ids on disk, with no copy of the slug rules here: the properties are
// "a term page lists published articles" and "every article that carries a term is
// reachable from the term's page".
const blogEntries = readEntries('blog');
const draftBlogIds = new Set(blogEntries.filter((entry) => entry.draft).map((e) => e.id));
const allBlogIds = new Set(blogEntries.map((entry) => entry.id));

/** The published articles a built page links to, by id. */
function linkedArticles(page) {
  const html = indexHtml.get(page) ?? '';
  return [...html.matchAll(/href="\/blog\/([^"/?#]+)"/g)]
    .map((match) => match[1])
    .filter((id) => allBlogIds.has(id));
}

function termPageChecks({ label, pages, expected, noun }) {
  const links = new Map(pages.map((page) => [page, linkedArticles(page)]));
  const empty = pages.filter((page) => links.get(page).length === 0);
  check(
    `every ${label} page lists at least one article (${pages.length} pages)`,
    empty.length === 0,
    empty.join(', '),
  );

  const leaked = [...links].filter(([, ids]) => ids.some((id) => draftBlogIds.has(id)));
  check(
    `no ${label} page links a draft`,
    leaked.length === 0,
    leaked.map(([page]) => page).join(', '),
  );

  const reachable = new Set([...links.values()].flat());
  const unreachable = expected.filter((entry) => !reachable.has(entry.id));
  check(
    `every ${noun} article is reachable from a ${label} page (${expected.length})`,
    expected.length > 0 && unreachable.length === 0,
    unreachable.length > 0
      ? `not linked anywhere: ${unreachable.map((entry) => entry.id).join(', ')}`
      : `reachable: ${expected.map((entry) => entry.id).join(', ')}`,
  );
}

termPageChecks({
  label: 'tag',
  pages: tagPages,
  // An article only reaches a tag page through a tag it actually carries.
  expected: blogEntries.filter((entry) => !entry.draft && entry.tags.length > 0),
  noun: 'tagged',
});
termPageChecks({
  label: 'category',
  pages: categoryPages,
  // `category` is required by the schema, so every published article has one.
  expected: blogEntries.filter((entry) => !entry.draft),
  noun: 'published',
});

// 11. Article footers (P2-06). `getStaticPaths` hands `relatedPosts`' list to the footer
// with the older/newer pair removed, so one article is linked once per page. Dropping
// that subtraction is silent in the markup — the reader sees the same title twice — and
// nothing in the source says which list a link came from, so the observable is the link
// multiset: no article page links any article twice, links itself, or (when the
// collection has a second article) links nothing at all.
const articleLinks = new Map(articlePages.map((page) => [page, linkedArticles(page)]));
const duplicatedLinks = [];
const selfLinks = [];
for (const [page, ids] of articleLinks) {
  const seen = new Set();
  const repeated = new Set();
  for (const id of ids) {
    if (seen.has(id)) repeated.add(id);
    seen.add(id);
  }
  if (repeated.size > 0) duplicatedLinks.push(`${page} → ${[...repeated].join(', ')}`);

  const ownId = page.slice('blog/'.length).replace(/\/index\.html$/i, '');
  if (seen.has(ownId)) selfLinks.push(`${page} → ${ownId}`);
}
check(
  `no article page links the same article twice (${articlePages.length} pages)`,
  duplicatedLinks.length === 0,
  duplicatedLinks.join('; '),
);
check('no article page links itself', selfLinks.length === 0, selfLinks.join('; '));
const barrenFooters = articlePages.filter((page) => articleLinks.get(page).length === 0);
check(
  `every article page links another article (${articlePages.length} pages)`,
  articlePages.length < 2 || barrenFooters.length === 0,
  articlePages.length < 2 ? 'one article on disk: nothing to link' : barrenFooters.join(', '),
);

// 12. The sitemap against `robots.txt` (P2-08). Both files are instructions to a
// crawler and the build writes both, so they are compared here rather than trusted: a
// sitemap entry under a `Disallow:` prefix invites a fetch the same build forbids.
// Read from `dist/robots.txt`, not from a constant, so a route that gains a `Disallow`
// line is covered without editing this check.
const sitemapPaths = [...sitemapUrls].map((url) => new URL(url).pathname);
const sitemapOrigins = new Set([...sitemapUrls].map((url) => new URL(url).origin));
check(
  'robots.txt points at the sitemap and every entry sits on one origin',
  robots !== '' &&
    sitemapOrigins.size === 1 &&
    robots.includes(`Sitemap: ${[...sitemapOrigins][0]}/sitemap`),
  `robots.txt ${robots === '' ? 'missing' : 'present'}, origins: ${[...sitemapOrigins].join(', ') || 'none'}`,
);
const forbidden = sitemapPaths.filter((path) =>
  disallowed.some((prefix) => path.startsWith(prefix)),
);
check(
  `the sitemap lists nothing robots.txt disallows (${disallowed.join(', ') || 'nothing disallowed'})`,
  forbidden.length === 0,
  forbidden.map((path) => path).join(', '),
);

// The other direction, which the loop above cannot see: that loop walks the pages and asks
// about each page's sitemap entry, so a listed URL that no page serves is green there.
// Appending a `<loc>` for a route the build never emitted stayed green before this
// assertion existed (F30).
// `sitemap-index.xml` lists the child sitemap it points at, which is a file, not a page, so
// the assertion is over the URLs that are meant to be pages: every sitemap path that is not
// itself one of the emitted sitemap files.
const sitemapFilePaths = new Set(sitemapFiles.map((file) => `/${relative(distDir, file)}`));
const pageSitemapPaths = sitemapPaths.filter((path) => !sitemapFilePaths.has(path));
const unserved = pageSitemapPaths.filter((path) => !pageRoutes.includes(path));
check(
  'every sitemap path is a page the build emitted',
  unserved.length === 0,
  unserved.length === 0
    ? `${pageSitemapPaths.length} paths`
    : `no page serves ${unserved.join(', ')}`,
);

// What neither direction can see, and what would: a route that stops being emitted *and*
// stops being listed leaves no artefact to compare against, so this pair cannot notice it
// and a green `verify` must not be read as "every route still exists". `check:browser`'s
// link sweep is the half that can — it follows the `href`s the site publishes and fails on
// one that does not answer 200 — but only while something still links to the route.

// 13. The search index endpoint (P3-06). This file is invisible to every other check
// here, which is why it needs its own: the page walk above looks for `index.html`,
// `@astrojs/sitemap` skips non-page routes, and the link sweep follows `href`s — so if
// `dist/search-index.json` stopped being emitted, every other assertion would stay green
// while the combobox searched nothing. The expectation is read from the entries on disk
// rather than from a count, so the render gate's draft probes (which add an entry with
// `draft: true`) change both sides of the comparison instead of failing it.
{
  const indexPath = join(distDir, 'search-index.json');
  const emitted = existsSync(indexPath);
  check(
    'search-index.json: the endpoint emitted a file',
    emitted,
    emitted ? relative(distDir, indexPath) : 'missing — the combobox would search nothing',
  );

  let index = null;
  if (emitted) {
    try {
      index = JSON.parse(readFileSync(indexPath, 'utf8'));
    } catch (error) {
      check('search-index.json: parses as JSON', false, `${error.name}: ${error.message}`);
    }
  }

  const documents = Array.isArray(index?.documents) ? index.documents : null;
  check(
    'search-index.json: is a versioned index with documents',
    index !== null && index.version === 1 && documents !== null,
    index === null
      ? 'no index'
      : `version ${String(index.version)}, ${documents?.length ?? 'no'} documents`,
  );

  if (documents !== null) {
    // Both directions, derived from the frontmatter: every published entry must have a
    // document, and no draft may have one. A filter that drops everything and a filter
    // that drops nothing are different bugs, and each fails its own assertion.
    const entriesOf = (collection, kind) =>
      readEntries(collection).map((entry) => ({
        href: `/${collection}/${entry.id}`,
        kind,
        id: entry.id,
        draft: entry.draft,
      }));
    const entries = [...entriesOf('blog', 'article'), ...entriesOf('projects', 'project')];
    const published = entries.filter((entry) => !entry.draft);
    const drafts = entries.filter((entry) => entry.draft);
    const hrefs = documents.map((document) => document.href);
    const missing = published.filter((entry) => !hrefs.includes(entry.href));
    const leaked = drafts.filter((entry) => hrefs.includes(entry.href));
    const duplicated = hrefs.filter((href, position) => hrefs.indexOf(href) !== position);
    const malformed = documents.filter(
      (document) =>
        typeof document.title !== 'string' ||
        document.title.trim() === '' ||
        typeof document.summary !== 'string' ||
        (document.kind !== 'article' && document.kind !== 'project'),
    );
    const wrongKind = documents.filter((document) => {
      const expected = entries.find((entry) => entry.href === document.href);
      return expected !== undefined && expected.kind !== document.kind;
    });

    check(
      `search-index.json: every published entry has a document (${published.length} entries)`,
      published.length > 0 && missing.length === 0,
      published.length === 0
        ? 'no published entries on disk: nothing to test with'
        : missing.map((entry) => entry.id).join(', '),
    );
    check(
      `search-index.json: no draft is indexed (${drafts.length} drafts on disk)`,
      leaked.length === 0,
      drafts.length === 0
        ? 'no drafts present to test with'
        : leaked.map((entry) => entry.id).join(', '),
    );
    check(
      'search-index.json: each href appears once',
      duplicated.length === 0,
      [...new Set(duplicated)].join(', '),
    );
    check(
      'search-index.json: every document has a title, a summary and a known kind',
      malformed.length === 0,
      malformed.map((document) => String(document.href)).join(', '),
    );
    check(
      'search-index.json: each document knows whether it is an article or a project',
      wrongKind.length === 0,
      wrongKind.map((document) => `${document.href}: ${String(document.kind)}`).join(', '),
    );
  }
}

// 14. The search page's no-JavaScript fallback (P3-06). The page is a shell filled by an
// island, so without JavaScript it is an input that does nothing — which is why the page
// must say so and point at the two archives. A `<noscript>` that exists but names neither
// archive would pass a presence check and still be a dead end.
{
  const html = indexHtml.get(pageFile.get('/search') ?? '') ?? '';
  const noscript = /<noscript>([\s\S]*?)<\/noscript>/.exec(html)?.[1] ?? '';
  const text = noscript
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  check(
    'search: the page carries a no-JavaScript message',
    text !== '',
    text === '' ? 'no <noscript> content' : text.slice(0, 80),
  );
  check(
    'search: the no-JavaScript message links both archives',
    /href="\/blog"/.test(noscript) && /href="\/projects"/.test(noscript),
    `blog=${/href="\/blog"/.test(noscript)} projects=${/href="\/projects"/.test(noscript)}`,
  );
}

// 15. The admin surface is gone for good (ADR-006, P4R-01). These two assertions are
// what make the deletion permanent instead of one commit someone can quietly reverse:
// a route that comes back is caught by its path, and a browser Firebase SDK that comes
// back is caught by the string its imports leave in the code the build emits. Both read
// the artefact, so neither can be satisfied by a source tree that merely agrees with
// itself — and the page↔sitemap rules above are what then catch a reintroduced `/admin`
// page by what the page says about itself, without a filter clause naming it.
//
// Each assertion's check name is its stable id (`no dist/admin path`,
// `no firebase in emitted script`): a control pastes the line that fired, not an exit
// code, and `/admin` planted in `dist` trips two assertions on a tree that has both.
{
  const emittedFiles = walk(distDir);
  const relativeToDist = (file) => relative(distDir, file).replaceAll('\\', '/');

  // The route, as a path prefix rather than one file: `dist/admin/index.html` is the
  // shape today, but a nested page, a sibling file route (`dist/admin.html`, which is what
  // `pages/admin.astro` writes) or a chunk under it is the same defect.
  // Case-insensitive on both branches: the host serves `ADMIN.HTML` and `Admin/index.html`
  // as the dashboard too, and an exact-case filter passed a `dist/ADMIN.HTML` plant with a
  // byte-identical output (F53, the page-universe finding reaching this row).
  const adminPaths = emittedFiles
    .map(relativeToDist)
    .filter((path) => /^admin(?:\.html)?$/i.test(path) || path.toLowerCase().startsWith('admin/'));
  check(
    'no dist/admin path',
    adminPaths.length === 0,
    adminPaths.length === 0
      ? 'absent, as a deleted dashboard must be'
      : `emitted: ${adminPaths.join(', ')}`,
  );

  // The SDK and every `<script>` rule live in `script-scope.mjs`, so the same predicate a
  // test points at a temporary directory is the one this gate runs — a copy of the rule in
  // a test would stay green over a gate that had stopped matching.
  for (const { id, ok, detail } of scriptScopeChecks(distDir)) {
    check(id, ok, detail);
  }
}

failures += keystaticChecks(distDir);

console.log(
  failures === 0
    ? '\nall built-output checks passed'
    : `\n${failures} built-output check(s) failed`,
);
if (failures > 0) {
  process.exitCode = 1;
}
