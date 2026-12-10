import { describe, expect, it } from 'vitest';
import config from '../keystatic.config';
import { blogFrontmatterObject, projectFrontmatterObject } from './lib/content/schemas';

/**
 * The editor's form and the frontmatter schemas must agree, key for key (F36).
 *
 * `keystatic.config.ts` is a hand-written copy of both schemas, and before this test it
 * was typechecked by nothing — it sat outside every `tsconfig` `include` — so the two
 * could drift silently in either direction:
 *
 * - A key in a schema and not in the form is **dropped from the frontmatter on every
 *   save**. The editor writes what its form holds, so the author's value disappears on
 *   the next unrelated edit, and the build goes on accepting the file.
 * - A key in the form and not in a schema fails the build on save, because both schemas
 *   are `strictObject`s — loud, but only after the author has typed the value twice.
 *
 * One key is legitimately form-only, and listing it here is the record of why: `content`
 * is the MDX body, which the file carries after the frontmatter rather than inside it.
 * `slug` is on both lists now that it is a tolerated frontmatter key (§5) — the form needs
 * it because Keystatic's `slugField` is required, and the schema has it so the editor's
 * save parses; the loader is what makes a non-empty value agree with the file name.
 */
const FORM_ONLY_KEYS = ['content'];

type CollectionConfig = { schema: Record<string, unknown> };

function collectionFor(name: 'blog' | 'projects'): CollectionConfig {
  const collection = (config.collections as Record<string, CollectionConfig | undefined>)[name];
  if (collection === undefined)
    throw new Error(`keystatic.config.ts declares no "${name}" collection`);

  return collection;
}

function formKeys(name: 'blog' | 'projects'): string[] {
  return Object.keys(collectionFor(name).schema).filter((key) => !FORM_ONLY_KEYS.includes(key));
}

function schemaKeys(object: { shape: Record<string, unknown> }): string[] {
  return Object.keys(object.shape);
}

describe('the editor form matches the frontmatter contract', () => {
  const rows = [
    { name: 'blog' as const, keys: () => schemaKeys(blogFrontmatterObject) },
    { name: 'projects' as const, keys: () => schemaKeys(projectFrontmatterObject) },
  ];

  for (const row of rows) {
    it(`offers exactly the ${row.name} fields the schema declares, so a save loses nothing`, () => {
      expect(formKeys(row.name).sort()).toEqual(row.keys().sort());
    });

    it(`keeps the documented exception on the ${row.name} form, so the list cannot go stale`, () => {
      // The guard on the exception list itself: an exception for a key the form no longer
      // has would hide a form-only field from the comparison above.
      for (const key of FORM_ONLY_KEYS)
        expect(Object.keys(collectionFor(row.name).schema)).toContain(key);
    });
  }
});
