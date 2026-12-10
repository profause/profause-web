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
 *   slugifies, and `fields.slug` is that field — keyed `title`, so what it holds is the
 *   article's title and nothing else. No key in this form defines the address.
 * - The **body is the MDX file's content**, not a frontmatter key: `contentField:
 *   'content'` maps the `content` field to the text after the `---` block, which is
 *   where the articles' prose lives.
 *
 * **The slug field is keyed `title`, and that is load-bearing.** Keystatic's
 * `fields.slug(…).serializeWithSlug({ name, slug })` returns `value: name` — the raw
 * text typed into the name input — and when that field is the collection's `slugField`
 * it is written under its own key as `slug: <typed title>`. Astro's `glob` loader takes
 * a truthy frontmatter `slug` as the entry id, so a created entry would be stored under
 * the typed title instead of its file name and the build would fail:
 *
 *   ./src/content/blog/<name>.mdx: the entry is not stored under its file name
 *   "<name>" (stored instead as "<Typed title>")
 *
 * Keyed `title`, that same raw name lands in `title` — where the schema already wants
 * it — and the form writes no `slug` key at all. Measured in a browser: a create wrote
 * `title: Editor round trip probe` with no `slug`, the file name was the slugified
 * title, and `astro build` exited 0. An edit of an existing entry behaves the same way.
 * The §5 tolerance stays for files written by hand or by an older editor, and the
 * loader still refuses any `slug` that disagrees with the file name.
 *
 * **What a save writes:** the frontmatter keys above, then the body immediately after
 * the closing `---` with no blank line between them. That is accepted by the build, but
 * `npm run format` is not a no-op on it — prettier adds the blank line after the fence,
 * so `verify` stops at `format:check` until it runs. The loop after a save is therefore:
 * save, `npm run format`, `npm run verify`, commit. `docs/CONTENT.md` says the same
 * thing where an author will read it.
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
      slugField: 'title',
      entryLayout: 'content',
      columns: ['title', 'publishedAt', 'draft'],
      schema: {
        title: fields.slug({ name: { label: 'Title' } }),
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
      slugField: 'title',
      entryLayout: 'content',
      columns: ['title', 'startDate', 'draft'],
      schema: {
        title: fields.slug({ name: { label: 'Title' } }),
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
