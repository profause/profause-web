/**
 * Site identity. One place for the name, the canonical origin and the copy the
 * shell and the SEO tags share (P2-02, P2-08).
 *
 * `url` is the owner's apex domain (decision, 2026-12-10): every canonical,
 * `og:url`, sitemap entry and `robots.txt` `Sitemap:` line is derived from it, and
 * `apps/web/astro.config.mjs` passes it to `site`, so `Astro.site` and this
 * constant cannot drift.
 */
export const SITE = {
  name: 'profause',
  /** Apex origin, no trailing slash — matches `Astro.site` and `site` in astro.config. */
  url: 'https://profause.online',
  title: 'profause — engineering notes',
  description:
    'Articles, projects and curated engineering news on backend, frontend, infrastructure and AI.',
  author: 'profause',
  lang: 'en',
} as const;

/** Absolute URL for a site-relative path (`/` → `https://profause.online/`). */
export function absoluteUrl(path: string): string {
  const base = SITE.url.replace(/\/$/, '');
  if (path === '' || path === '/') {
    return `${base}/`;
  }
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}
