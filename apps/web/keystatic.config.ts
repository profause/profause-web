import { collection, config, fields } from '@keystatic/core';

/**
 * The browser editor for `src/content/**` — local mode only (`docs/CONTENT.md`,
 * "Editing in a browser").
 *
 * `storage: { kind: 'local' }` means the editor talks to the filesystem through the
 * dev server: it starts with `npm run dev -w apps/web`, it is guarded behind
 * `command === 'dev'` in `astro.config.mjs`, and it cannot write anything on the
 * public site, which is built from the same MDX files by `astro build` with no
 * Keystatic code in the output (`scripts/verify/keystatic.mjs` asserts that).
 *
 * Every field below maps onto a rule that `src/lib/content/schemas.ts` already
 * enforces — the same names, the same shapes, no rule added here. The editor is a
 * form over the files, not a second source of truth: what it writes still has to
 * pass `auditedMarkdownLoader` and the zod schemas, and a value this form would
 * allow but the schema rejects (a `description` over 200 characters, an impossible
 * calendar day, a `javascript:` cover URL) still fails the build.
 *
 * Two shapes are stated rather than implied, because neither is visible from the
 * editor:
 *
 * - The **slug comes from the file name**, not from frontmatter (the loader derives
 *   entry ids from the path). Keystatic needs a field to hold the entry name it
 *   slugifies, and `fields.slug` is that field; it is the one key here with no
 *   counterpart in `schemas.ts`.
 * - The **body is the MDX file's content**, not a frontmatter key: `contentField:
 *   'content'` maps the `content` field to the text after the `---` block, which is
 *   where the articles' prose lives.
 *
 * **What a save writes, measured in a browser:** `slug: ''` as the first frontmatter key
 * (the slug field has to exist — Keystatic 0.6 requires a `slugField` in every
 * collection — and the entry's id comes from the file name), and the body immediately
 * after the closing `---` with no blank line. Both are accepted by the build: the
 * tolerated `slug` key is §5's, and the loader refuses any value that is present and not
 * the file name. The missing blank line is the one thing a save does not do for you —
 * `npm run format` adds it, and `verify` stops at `format:check` without it. The loop
 * after a save is therefore: save, `npm run format`, `npm run verify`, commit.
 * `docs/CONTENT.md` says the same thing where an author will read it.
 *
 * The field list below is a copy of both zod schemas, which is why
 * `src/keystatic.config.test.ts` compares the two key for key and this file is in the
 * `tsconfig.json` `include`: a field the form lacks is dropped from the frontmatter on a
 * save, and nothing else would notice.
 */
export default config({
  storage: { kind: 'local' },
  ui: {
    brand: { name: 'profause content' },
    navigation: {
      Content: ['blog', 'projects'],
    },
  },
  collections: {
    blog: collection({
      label: 'Articles',
      // No trailing slash: entries are `src/content/blog/<slug>.mdx`, one file each,
      // which is also the URL slug (`docs/CONTENT.md`).
      path: 'src/content/blog/*',
      format: { data: 'yaml', contentField: 'content' },
      slugField: 'slug',
      entryLayout: 'content',
      columns: ['title', 'publishedAt', 'draft'],
      schema: {
        slug: fields.slug({ name: { label: 'Title' } }),
        title: fields.text({ label: 'Title', validation: { isRequired: true } }),
        description: fields.text({
          label: 'Description',
          description:
            'One or two sentences, 200 characters at most. Used for the card and the meta description.',
          validation: { isRequired: true, length: { max: 200 } },
          multiline: true,
        }),
        publishedAt: fields.date({ label: 'Published', validation: { isRequired: true } }),
        updatedAt: fields.date({
          label: 'Updated',
          description: 'Optional. Must not be earlier than Published.',
        }),
        author: fields.text({ label: 'Author', validation: { isRequired: true } }),
        tags: fields.array(fields.text({ label: 'Tag', validation: { isRequired: true } }), {
          label: 'Tags',
          itemLabel: (props) => props.value,
        }),
        category: fields.text({
          label: 'Category',
          description:
            'A free string, like a tag: a new one gets its own page with no code change.',
          validation: { isRequired: true },
        }),
        draft: fields.checkbox({
          label: 'Draft',
          description:
            'A draft is stored and never published: no page, no listing, no search result.',
          defaultValue: true,
        }),
        coverImage: fields.text({
          label: 'Cover image',
          description:
            'A site path such as /images/blog/entry.webp, or an https URL. Validated but not rendered yet.',
        }),
        content: fields.mdx({ label: 'Body', options: { image: false } }),
      },
    }),
    projects: collection({
      label: 'Projects',
      path: 'src/content/projects/*',
      format: { data: 'yaml', contentField: 'content' },
      slugField: 'slug',
      entryLayout: 'content',
      columns: ['title', 'startDate', 'draft'],
      schema: {
        slug: fields.slug({ name: { label: 'Title' } }),
        title: fields.text({ label: 'Title', validation: { isRequired: true } }),
        summary: fields.text({
          label: 'Summary',
          description: 'What the project is and what it cost, in a sentence or two.',
          validation: { isRequired: true },
          multiline: true,
        }),
        stack: fields.array(
          fields.text({ label: 'Technology', validation: { isRequired: true } }),
          {
            label: 'Stack',
            description: 'At least one: a project with no stack is not an entry.',
            itemLabel: (props) => props.value,
          },
        ),
        repoUrl: fields.url({ label: 'Repository URL', description: 'Optional, http(s) only.' }),
        liveUrl: fields.url({ label: 'Live URL', description: 'Optional, http(s) only.' }),
        startDate: fields.date({ label: 'Started', validation: { isRequired: true } }),
        endDate: fields.date({
          label: 'Finished',
          description: 'Optional. Must not be earlier than Started.',
        }),
        featured: fields.checkbox({ label: 'Featured', defaultValue: false }),
        draft: fields.checkbox({
          label: 'Draft',
          description:
            'A draft is stored and never published: no page, no listing, no search result.',
          defaultValue: true,
        }),
        content: fields.mdx({ label: 'Body', options: { image: false } }),
      },
    }),
  },
});
