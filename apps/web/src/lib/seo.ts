import type { CollectionEntry } from 'astro:content';
import { SITE } from './site';

/**
 * SEO tags (P2-08).
 *
 * Every absolute URL on the site is derived here from `SITE.url` and the *served*
 * path (`Astro.url.pathname`, which ADR-005 keeps equal to the URL hosting answers),
 * so no canonical can acquire a `.html` suffix or point at a redirect, and no entry
 * hardcodes a host.
 *
 * `canonicalUrl` is the only place that builds one; the layout and the JSON-LD call it
 * with the same input.
 */

/** Absolute canonical URL for a served pathname. `/about` → `https://…/about`. */
export function canonicalUrl(pathname: string): string {
  const base = SITE.url.replace(/\/$/, '');
  const clean = pathname === '' ? '/' : pathname;
  // Strip a trailing slash (except for the root) and any `.html` form, so a page
  // reached by either cannot emit a canonical the host would redirect.
  const withoutHtml = clean.replace(/\.html$/, '');
  const normalized =
    withoutHtml !== '/' && withoutHtml.endsWith('/') ? withoutHtml.slice(0, -1) : withoutHtml;
  return `${base}${normalized === '/' ? '/' : normalized}`;
}

/** Absolute URL of the site-wide Open Graph image. */
export function openGraphImageUrl(): string {
  return canonicalUrl('/og-default.png');
}

export interface OpenGraph {
  title: string;
  description: string;
  url: string;
  type: 'website' | 'article';
  image: string;
  siteName: string;
  locale: string;
}

/** Open Graph tags for a page; Twitter tags are derived from the same object. */
export function openGraph(input: {
  title: string;
  description: string;
  pathname: string;
  type?: OpenGraph['type'];
}): OpenGraph {
  return {
    title: input.title,
    description: input.description,
    url: canonicalUrl(input.pathname),
    type: input.type ?? 'website',
    image: openGraphImageUrl(),
    siteName: SITE.name,
    locale: 'en',
  };
}

/**
 * JSON-LD for an article page.
 *
 * `headline`/`description` come from frontmatter, `datePublished`/`dateModified` from
 * the parsed frontmatter dates (already `Date` objects), and `mainEntityOfPage` from
 * the same canonical the page declares — so the structured data cannot disagree with
 * the visible metadata.
 */
export function articleJsonLd(entry: CollectionEntry<'blog'>, pathname: string) {
  const url = canonicalUrl(pathname);
  return {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: entry.data.title,
    description: entry.data.description,
    datePublished: entry.data.publishedAt.toISOString(),
    dateModified: (entry.data.updatedAt ?? entry.data.publishedAt).toISOString(),
    author: { '@type': 'Person', name: entry.data.author },
    publisher: { '@type': 'Organization', name: SITE.name, url: SITE.url },
    image: [openGraphImageUrl()],
    mainEntityOfPage: { '@type': 'WebPage', '@id': url },
    keywords: [entry.data.category, ...entry.data.tags].join(', '),
    url,
  };
}

/**
 * Serialise JSON-LD for a `<script type="application/ld+json">` element.
 *
 * `<` is escaped so a `</script>` inside any value cannot end the element early — the
 * values come from author-controlled frontmatter, which is trusted but not worth a
 * parsing edge case.
 */
export function serializeJsonLd(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}
