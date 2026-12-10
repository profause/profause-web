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
    // `/admin` is excluded as well, and not as a matter of taste: `public/robots.txt`
    // disallows it because the dashboard is not content, and a sitemap is a list of
    // pages the crawler is invited to index. Listing a page the same file forbids is
    // two instructions that contradict each other — the sitemap wins in practice,
    // because it is the one a crawler acts on. `scripts/verify/build.mjs` reads the
    // `Disallow:` lines out of the built `robots.txt` and fails if any sitemap entry
    // starts with one, so a route added later with a `Disallow` line cannot silently
    // reappear here.
    sitemap({
      filter: (page) => !page.endsWith('/404') && !new URL(page).pathname.startsWith('/admin'),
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
