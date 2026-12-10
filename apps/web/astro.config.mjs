// @ts-check
import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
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
  // MDX is the authoring format for articles and projects (docs/ARCHITECTURE.md
  // §1–§2), so the integration is what lets `src/content/**` carry `.mdx` entries.
  integrations: [mdx()],
  vite: {
    plugins: [tailwindcss()],
  },
});
