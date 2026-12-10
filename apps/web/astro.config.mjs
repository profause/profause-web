// @ts-check
import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';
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
    // The rule for the two clauses below is a property of the page, not a taste:
    // **a page that says `noindex` must not be invited by the sitemap**, because a
    // sitemap entry and a `noindex` are two instructions to the same crawler and the
    // site does not get to choose which one it resolves. So `/search` is excluded here
    // while it carries `robots="noindex, follow"`, and `/admin` is excluded here because
    // it will carry `robots="noindex, nofollow"` (F21); until that lands it is a
    // dashboard with no meta, excluded because `public/robots.txt` disallows it.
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
        return !page.endsWith('/404') && pathname !== '/search' && !pathname.startsWith('/admin');
      },
    }),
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
