/**
 * The content library's public surface for pages.
 *
 * Everything exported here is pure — no `astro:content` import, no filesystem, no
 * Astro runtime, no clock and no locale — so a page can call it in a frontmatter
 * block and a test can call it without a build. `taxonomy.ts` uses `node:crypto` for
 * one thing only: a deterministic slug digest, so a term with no ASCII left still has
 * a stable, distinct URL. Pages import from this module rather than from the individual
 * files, so moving a helper does not touch them.
 *
 * `entries.ts`-shaped types (`BlogEntryLike`, `ProjectEntryLike`) are structural: the
 * `CollectionEntry<'blog'>` objects `getCollection` returns satisfy them as they are.
 */
export * from './fold';
export * from './order';
export * from './pagination';
export * from './posts';
export * from './reading-time';
export * from './search';
export * from './taxonomy';
export * from './types';
