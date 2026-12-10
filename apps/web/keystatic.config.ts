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
 * **Measured limit, and the reason this editor is read-only for now:** saving writes the
 * slug field into the frontmatter as `slug: ''` (measured in a browser: a draft entry
 * saved from the editor came back with that key at the top of its frontmatter), and
 * `schemas.ts` uses `z.strictObject`, so the build then fails on an unexpected key. The
 * editor can open and display every entry in the tree today; it must not be used to
 * save until the lead decides whether `slug` becomes part of the §5 frontmatter
 * contract or the field is dropped from this config. `docs/CONTENT.md` says the same
 * thing where an author will read it.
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
