// @ts-check
import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import react from '@astrojs/react';
import sitemap from '@astrojs/sitemap';
import keystatic from '@keystatic/astro';
import tailwindcss from '@tailwindcss/vite';
import { loadEnv } from 'vite';
import { parsePublicEnv } from './src/lib/env';

/**
 * The public Firebase config is validated while the config is loaded, so
 * `astro dev`, `astro check` and `astro build` all fail fast, naming the
 * missing key, instead of shipping a broken bundle (P1-04).
 */
const mode = process.env.NODE_ENV === 'development' ? 'development' : 'production';
const fileEnv = loadEnv(mode, process.cwd(), '');
parsePublicEnv({ ...fileEnv, ...process.env });

/**
 * The editor is a **dev-only** integration, and this is the guard that keeps it out of
 * the public site (P3-04, ADR-001 revisit).
 *
 * `command` is the first argument the Astro CLI was given — `dev`, `build`, `check`,
 * `sync`. Not `NODE_ENV`: that is a shell variable anyone can flip, and flipping it
 * must not be able to put a React admin bundle on a static site. With the editor
 * excluded, `keystatic()` and the React renderer are never registered, so `astro
 * build` compiles no `.jsx`/`.tsx` island and emits nothing from either package.
 *
 * The guard is asserted on the artefact rather than trusted: `scripts/verify/
 * keystatic.mjs` fails the build if `dist/` carries a `/keystatic` route, lists it in
 * the sitemap, or contains any emitted file mentioning `keystatic`. Removing this
 * condition makes those assertions fail, which is the control measured for the task.
 *
 * `astro check` in the root `verify` does not build, so including the integration
 * there would be harmless — but it is not included, because the only two states worth
 * having are "dev has the editor" and "everything else does not".
 */
const command = process.argv[2];
const isDev = command === 'dev';

export default defineConfig({
  // Static generation is an architectural constraint (docs/ARCHITECTURE.md §1, ADR-001).
  output: 'static',
  // The owner's apex domain (decision, 2026-12-10). `Astro.site` is what every
  // canonical, `og:url` and sitemap entry is derived from (P2-08), so it is set
  // before any of them are written. No trailing slash: `new URL('/about', site)`
  // then reads the same as the URL hosting serves.
  site: 'https://profause.online',
  // Hosting answers extensionless URLs with no trailing slash (firebase.json:
  // cleanUrls + trailingSlash: false). `build.format: 'directory'` emits
  // `route/index.html`, which hosting serves at `/route`, and `Astro.url.pathname`
  // reports that same `/route`, so anything derived from it (canonicals, og:url,
  // aria-current, breadcrumbs) is a URL the host answers with 200. `format: 'file'`
  // would emit `route.html` and give `Astro.url.pathname` the `/route.html` form
  // that hosting 301s to `/route` — a redirect behind every derived URL (P1-08,
  // Phase 2 nav links).
  trailingSlash: 'never',
  build: { format: 'directory' },
  integrations: [
    // MDX is the authoring format for articles and projects (docs/ARCHITECTURE.md
    // §1–§2), so the integration is what lets `src/content/**` carry `.mdx` entries.
    mdx(),
    // The sitemap is derived from the pages the build actually emitted, not from a
    // hand-kept route list that drifts the first time a route is added (P2-08). The
    // `404` route is excluded by the integration.
    //
    // The rule for the clauses below is a property of the page, not a taste:
    // **a page that says `noindex` must not be invited by the sitemap**, because a
    // sitemap entry and a `noindex` are two instructions to the same crawler and the
    // site does not get to choose which one it resolves. So `/search` is excluded here
    // while it carries `robots="noindex, follow"`, and `/admin` is excluded here because
    // it will carry `robots="noindex, nofollow"` (F21); until that lands it is a
    // dashboard with no meta, excluded because `public/robots.txt` disallows it.
    //
    // `/keystatic` is excluded for a third reason: the editor is dev-only, so a
    // production build that emitted the route would be a defect, and this filter is the
    // second half of the guard that keeps it out — `scripts/verify/keystatic.mjs`
    // asserts both the missing route and its absence here.
    //
    // Either way the exclusion is checked rather than trusted: `scripts/verify/build.mjs`
    // reads each built page's robots meta and the `Disallow:` lines out of the built
    // `robots.txt`, and fails if a page carrying `noindex` is listed here *or* is
    // disallowed there (a disallowed page is never fetched, so its meta is never read —
    // the one combination worse than either instruction alone). It also fails if a page
    // with no meta is missing from the sitemap, so deleting a clause below cannot go
    // unnoticed.
    sitemap({
      filter: (page) => {
        const { pathname } = new URL(page);
        return (
          !page.endsWith('/404') &&
          pathname !== '/search' &&
          !pathname.startsWith('/admin') &&
          !pathname.startsWith('/keystatic')
        );
      },
    }),
    // The editor and the React renderer it needs, in `astro dev` only. `@astrojs/react`
    // is registered here and nowhere else: no page imports a React island, so a
    // production build has no reason to compile one (see `isDev` above).
    ...(isDev ? [react(), keystatic()] : []),
  ],
  markdown: {
    shikiConfig: {
      // Two themes, both emitted as CSS custom properties on every token, so
      // `src/styles/global.css` can pick one with `light-dark()` and the code block
      // follows the visitor's scheme (including a manual override) instead of staying
      // light-on-light. A single theme puts light-only token colours on a dark
      // background, which is what axe reported as a contrast failure in dark mode.
      themes: { light: 'github-light-high-contrast', dark: 'github-dark-high-contrast' },
      wrap: false,
    },
  },
  vite: {
    plugins: [tailwindcss()],
  },
});
