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
  vite: {
    plugins: [tailwindcss()],
  },
});
