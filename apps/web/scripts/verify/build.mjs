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
import { join, posix, relative } from 'node:path';
import { keystaticChecks } from './keystatic.mjs';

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
const builtPages = walk(distDir, (name) => name === 'index.html' || name === '404.html').map(
  (path) => relative(distDir, path),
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
    .filter((page) => page.startsWith(`${route}/`) && page !== `${route}/index.html`)
    .map((page) => page.slice(route.length + 1).replace(/\/index\.html$/, ''));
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
  const listingHtml = indexHtml.get(`${route}/index.html`) ?? '';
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
  page.endsWith('/index.html') &&
  page !== 'blog/index.html' &&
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
const STATUS_PAGES = new Set(['404.html']);

const pageRoutes = builtPages
  .filter((page) => !STATUS_PAGES.has(page))
  .map((page) => {
    const route = page.replace(/index\.html$/, '').replace(/\/$/, '');
    return route === '' ? '/' : `/${route}`;
  });

for (const route of pageRoutes) {
  const page = route === '/' ? 'index.html' : `${route.slice(1)}/index.html`;
  const html = indexHtml.get(page) ?? '';
  const canonical = /<link rel="canonical" href="([^"]+)"/.exec(html)?.[1] ?? '';
  const ogUrl = /<meta property="og:url" content="([^"]+)"/.exec(html)?.[1] ?? '';
  const expected = `https://profause.online${route}`;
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
  const html = indexHtml.get('404.html') ?? '';
  check('404: is marked noindex', /<meta name="robots" content="noindex"/.test(html));
  check('404: emits no canonical', !/<link rel="canonical"/.test(html));
  check('404: is not in the sitemap', ![...sitemapUrls].some((url) => url.endsWith('/404')));
}

// 7. The Open Graph image exists in the build at the URL the pages point at.
{
  const ogImage =
    /<meta property="og:image" content="([^"]+)"/.exec(indexHtml.get('index.html') ?? '')?.[1] ??
    '';
  const imageFile = join(distDir, ogImage.replace('https://profause.online/', ''));
  check(
    'og:image is an absolute URL on the site origin',
    ogImage === 'https://profause.online/og-default.png',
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
check('blog/tags/index.html exists (taxonomy index)', builtPages.includes('blog/tags/index.html'));
const tagPages = builtPages.filter(
  (page) => page.startsWith('blog/tags/') && page !== 'blog/tags/index.html',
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
const page1Html = indexHtml.get('blog/index.html') ?? '';
const listedOnPage1 = publishedBlog.filter((entry) =>
  page1Html.includes(`href="/blog/${entry.id}"`),
).length;
const hasPage2 = builtPages.includes('blog/page/2/index.html');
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

  const ownId = page.slice('blog/'.length).replace(/\/index\.html$/, '');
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
  const html = indexHtml.get('search/index.html') ?? '';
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
  const adminPaths = emittedFiles
    .map(relativeToDist)
    .filter((path) => /^admin(\.html)?$/.test(path) || path.startsWith('admin/'));
  check(
    'no dist/admin path',
    adminPaths.length === 0,
    adminPaths.length === 0
      ? 'absent, as a deleted dashboard must be'
      : `emitted: ${adminPaths.join(', ')}`,
  );

  // The SDK, in **script scope**: every emitted `.js` file and every inline `<script>`
  // body. The scope is a claim about the question ("is a browser SDK bundled?"), not a
  // convenience: this site's own copy names "Firebase Hosting" as a technology in five
  // emitted files, so a site-wide scan could only go green by deleting the sentence that
  // describes the owner's project. The prose control — a planted page saying "Firebase"
  // in text — is what proves text stays out of scope.
  //
  // The predicate scans by default and exempts by name, which is the direction that fails
  // loudly. Skipping types the check does not recognise would hide the signal it exists
  // for: an `importmap` naming `gstatic.com/firebasejs` loads that SDK at runtime, so the
  // module it names never appears under `dist` for the `.js` sweep to find, and an
  // unlisted type would leave scope with no verdict at all.
  const PROSE_SCRIPT_TYPES = new Set(['application/ld+json']);

  /**
   * One `<script>` tag's attributes as lowercase name → value, a bare name mapping to
   * `''`. A regex per attribute is the shape that failed this assertion four ways in one
   * review: `SRC` in another case, an unquoted value, `src` with no value at all (which a
   * browser reads as the document URL, so it must reach the rule that calls `src=""` red),
   * and `data-src`, which contains `src` without being it. The same parser reads `type`,
   * where the regex failed in the other direction: `TYPE="application/ld+json"` prose
   * would have been read as executable and failed an id about bundled code. Parsing the
   * tag once closes the family rather than the four instances of it.
   */
  function parseAttrs(attrs) {
    const parsed = new Map();
    for (const match of attrs.matchAll(
      /(?:^|\s)([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g,
    )) {
      const name = match[1].toLowerCase();
      // First spelling wins, as in a browser; a later `src` does not override an earlier.
      if (parsed.has(name)) continue;
      parsed.set(name, match[2] ?? match[3] ?? match[4] ?? '');
    }
    return parsed;
  }

  // Matching is case-insensitive because an inlined env script spells its identifiers
  // `PUBLIC_FIREBASE_*`, `AIza…` keys aside. The set above is the one exemption, and it
  // is prose-in-a-script-tag: an article's own words, which would otherwise fail a gate
  // about bundled code.
  const isEmpty = (body) => body.trim() === '';
  const scriptBodies = [];
  const inlineCensus = new Map();
  const exemptCensus = new Map();
  const externalScripts = [];
  // Case-insensitive because the control F42 names is a `.JS` file: a bare `/\\.m?js$/`
  // reads `probe.mjs` and still misses `PROBE.JS`, which is the half of the same filter
  // the review called out.
  for (const file of emittedFiles.filter((name) => /\.(m?js)$/i.test(name))) {
    const body = readFileSync(file, 'utf8');
    // An empty file is not a body the scan could have read, and counting it as one is
    // how a scan passes over nothing. An emptied inline body is the same shape: a
    // `<script>` tag and nothing else.
    if (isEmpty(body)) continue;
    scriptBodies.push({ where: relativeToDist(file), body });
  }
  for (const file of emittedFiles.filter((name) => name.endsWith('.html'))) {
    const html = readFileSync(file, 'utf8');
    for (const [, attrs, body] of html.matchAll(
      // `i`, because an uppercase <SCRIPT> is the same element to a browser and was
      // invisible to every id here.
      /<script\b((?:[^>"']|"[^"]*"|'[^']*')*)>([\s\S]*?)<\/script>/gi,
    )) {
      // A script loaded from elsewhere is scanned by nobody here: its body is empty and
      // the file it names is not in `dist`. It is collected for the origin check below
      // instead of being counted as a second copy of the `.js` sweep.
      // Read through one parser rather than a regex per attribute: see `parseAttrs`.
      const attributes = parseAttrs(attrs);
      const src = attributes.get('src');
      if (src !== undefined) {
        externalScripts.push({ where: relativeToDist(file), src });
        continue;
      }
      const type = (attributes.get('type') ?? '').toLowerCase();
      const censusKey = type === '' ? 'untyped' : type.replace(/^application\//, '');
      if (PROSE_SCRIPT_TYPES.has(type)) {
        exemptCensus.set(censusKey, (exemptCensus.get(censusKey) ?? 0) + 1);
        continue;
      }
      // The census counts tags, so a type nobody has thought of is reported rather than
      // leaving scope; the scan counts content, so an empty body is not a body read.
      inlineCensus.set(censusKey, (inlineCensus.get(censusKey) ?? 0) + 1);
      if (isEmpty(body)) continue;
      scriptBodies.push({ where: `${relativeToDist(file)} (inline script)`, body });
    }
  }

  // A scan over zero bodies would be the fails-open shape this gate exists to remove,
  // and today it is not hypothetical: after P4R-01 the site emits no `.js` file at all
  // and every script is inline. The census rides this line: `untyped 22, module 45,
  // exempt ld+json 3` is the artefact as measured, and a type appearing here that nobody
  // expected is a decision someone has to make, rather than a body that quietly stopped
  // being scanned.
  const census = [
    ...[...inlineCensus]
      .sort(([a], [b]) => (a === 'untyped' ? -1 : b === 'untyped' ? 1 : a.localeCompare(b)))
      .map(([type, count]) => `${type} ${count}`),
    ...[...exemptCensus].map(([type, count]) => `exempt ${type} ${count}`),
  ].join(', ');
  const jsBodies = scriptBodies.filter(({ where }) => !where.endsWith('(inline script)')).length;
  check(
    'the script scan reads scripts (a pass must not mean zero)',
    scriptBodies.length > 0,
    `types: ${census} — ${jsBodies} .js file(s), ${
      scriptBodies.length - jsBodies
    } inline body(ies) scanned, ${externalScripts.length} script tag(s) with src`,
  );

  const mentionFirebase = scriptBodies.filter(({ body }) => /firebase/i.test(body));
  check(
    'no firebase in emitted script',
    mentionFirebase.length === 0,
    mentionFirebase.length === 0
      ? `${scriptBodies.length} script bodies scanned`
      : `found in ${mentionFirebase.map(({ where }) => where).join(', ')}`,
  );

  // A `<script src>` is the one hole both sweeps above leave, and it is the hole that
  // matters: the body is empty, so there is no script to scan, and the file it names is
  // fetched from somewhere else, so it is never under `dist` for the `.js` sweep to find.
  // `https://www.gstatic.com/firebasejs/…` is exactly the shape this gate exists to
  // forbid, and it would be invisible without this line.
  //
  // Four clauses, in order, because `.origin` alone blesses three bugs: a browser reads
  // `src=""` as the document URL and `src="?q=1"` as a same-document fetch, so both are
  // "same origin" while loading nothing this gate knows about; and `javascript:`/`data:`
  // resolve to origin `null`, which must stay red rather than be read as "no origin to
  // compare". Clause three is what does that work: a source without a scheme is not a
  // URL this rule can reason about, so it fails before any origin is parsed.
  //
  // The origin is the fourth spelling of it in this file — the sitemap/canonical
  // expectation and the two og-image checks carry the others — and unifying them is F34,
  // deliberately not this batch. It stays a literal rather than being read off the
  // sitemap because a rule about script origins should stand on its own value instead of
  // deriving "the site" from a sibling artefact that may be absent or broken.
  const SITE_ORIGIN = 'https://profause.online';
  const isSameOrigin = (src) => {
    if (src.trim() === '') return false;
    if (src.startsWith('/')) return !src.startsWith('//');
    if (!/^[a-z][a-z0-9+.-]*:/i.test(src)) return false;
    try {
      return new URL(src, SITE_ORIGIN).origin === SITE_ORIGIN;
    } catch {
      return false;
    }
  };
  const foreignScripts = externalScripts.filter(({ src }) => !isSameOrigin(src));
  check(
    'no script tag loads from another origin',
    foreignScripts.length === 0,
    foreignScripts.length === 0
      ? `${externalScripts.length} <script src> tag(s), all same-origin`
      : foreignScripts.map(({ where, src }) => `${where} loads ${JSON.stringify(src)}`).join(', '),
  );

  // A different question from the origin rule above, and a different hole: "is this
  // loaded from somewhere else?" is not "does this artefact contain it?". A same-origin
  // `src="/_astro/missing.js"` is ours and still loads nothing, and a remote URL is
  // neither read by the `.js` sweep nor present under `dist`. So every `<script src>`
  // must resolve — relative to the page that names it — to a file the build emitted.
  const distFile = new Set(emittedFiles.map(relativeToDist));
  const decodeSafely = (path) => {
    try {
      return decodeURIComponent(path);
    } catch {
      return path;
    }
  };
  const resolveInsideDist = (src, page) => {
    const path = src.split(/[?#]/)[0];
    if (path === '' || path.startsWith('//')) return null;
    if (/^[a-z][a-z0-9+.-]*:/i.test(path)) {
      let url;
      try {
        url = new URL(path);
      } catch {
        return null;
      }
      if (url.origin !== SITE_ORIGIN) return null;
      return url.pathname.replace(/^\/+/, '');
    }
    const base = path.startsWith('/') ? '/' : `/${posix.dirname(page)}/`;
    const resolved = posix.normalize(posix.join(base, path));
    return resolved.startsWith('/') ? resolved.slice(1) : null;
  };
  const unresolved = externalScripts
    .map(({ where, src }) => ({ where, src, target: resolveInsideDist(src, where) }))
    .filter(
      ({ target }) =>
        target === null || !(distFile.has(target) || distFile.has(decodeSafely(target))),
    );
  check(
    'no external script src',
    unresolved.length === 0,
    unresolved.length === 0
      ? `${externalScripts.length} <script src> tag(s), each one an emitted file`
      : unresolved
          .map(({ where, src, target }) =>
            target === null
              ? `${where} loads ${JSON.stringify(src)}, which is not a path under dist`
              : `${where} loads ${JSON.stringify(src)}, and dist has no ${target}`,
          )
          .join(', '),
  );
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
