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
 * Two differences are legitimate, and naming them here is the record of why:
 *
 * - `content` is **form-only**: the MDX body, which the file carries after the frontmatter
 *   rather than inside it.
 * - `slug` is **schema-only**: the frontmatter key §5 tolerates for a file written by hand
 *   or by an older editor. The form no longer writes one, because its slug field is keyed
 *   `title` — a `slug`-keyed field writes the typed title under `slug`, the loader takes
 *   that value as the entry id, and a created entry is then refused for not being stored
 *   under its file name. Measured: `slug: Create probe title` beside the file name is
 *   `astro build` exit 1 (F61), and the same create with the field keyed `title` writes no
 *   `slug` at all and builds.
 *
 * Both lists are checked for staleness below: an exception for a key that is no longer
 * where the list says it is would hide a real difference behind a comment.
 */
const FORM_ONLY_KEYS = ['content'];
const SCHEMA_ONLY_KEYS = ['slug'];

type CollectionConfig = { schema: Record<string, unknown> };

function collectionFor(name: 'blog' | 'projects'): CollectionConfig {
  const collection = (config.collections as Record<string, CollectionConfig | undefined>)[name];
  if (collection === undefined)
    throw new Error(`keystatic.config.ts declares no "${name}" collection`);

  return collection;
}

type SchemaObject = { shape: Record<string, unknown> };

function formKeys(name: 'blog' | 'projects'): string[] {
  return Object.keys(collectionFor(name).schema).filter((key) => !FORM_ONLY_KEYS.includes(key));
}

function schemaKeys(object: SchemaObject): string[] {
  return Object.keys(object.shape);
}

describe('the editor form matches the frontmatter contract', () => {
  const rows: { name: 'blog' | 'projects'; schema: SchemaObject }[] = [
    { name: 'blog', schema: blogFrontmatterObject },
    { name: 'projects', schema: projectFrontmatterObject },
  ];

  for (const row of rows) {
    it(`offers exactly the ${row.name} fields the schema declares, so a save loses nothing`, () => {
      const comparable = schemaKeys(row.schema).filter((key) => !SCHEMA_ONLY_KEYS.includes(key));

      expect(formKeys(row.name).sort()).toEqual(comparable.sort());
    });

    it(`keeps the documented differences on the ${row.name} form, so the list cannot go stale`, () => {
      // The guard on the exception lists themselves. An exception for a key that is no
      // longer on the side it is excepted from would hide a real difference behind a
      // comment: `content` must still be a form field, `slug` must still be a schema key
      // the form does not offer — which is the shape F61 was.
      for (const key of FORM_ONLY_KEYS)
        expect(Object.keys(collectionFor(row.name).schema)).toContain(key);
      for (const key of SCHEMA_ONLY_KEYS) {
        expect(schemaKeys(row.schema)).toContain(key);
        expect(Object.keys(collectionFor(row.name).schema)).not.toContain(key);
      }
    });
  }
});
