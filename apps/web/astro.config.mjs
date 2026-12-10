// @ts-check
import { defineConfig } from 'astro/config';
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
  // Hosting serves clean URLs with no trailing slash (firebase.json: cleanUrls +
  // trailingSlash: false), so emit `route.html` per route and let every URL Astro
  // generates (`Astro.url`, `import.meta.env.BASE_URL` links) match what the
  // deployed host answers with 200 instead of a redirect (P1-08, Phase 2 nav links).
  trailingSlash: 'never',
  build: { format: 'file' },
  vite: {
    plugins: [tailwindcss()],
  },
});
