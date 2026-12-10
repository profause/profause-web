import { defineCollection } from 'astro:content';
import { auditedMarkdownLoader } from './lib/content/loader';
import { blogFrontmatterSchema, projectFrontmatterSchema } from './lib/content/schemas';

/**
 * Content collections — docs/ARCHITECTURE.md §5.
 *
 * MDX in git is the only source of truth for articles and projects (§4); there is
 * no second article store. The frontmatter schemas themselves live in
 * `src/lib/content/schemas.ts` so they can be tested directly; this file only
 * wires them to the loaders, which is the part that needs the virtual
 * `astro:content` module.
 *
 * The loaders are `auditedMarkdownLoader`, a `glob` loader that also audits the raw
 * frontmatter dates before YAML can roll an impossible one forward
 * (`src/lib/content/loader.ts`). They carry no `generateId`, so the entry id is
 * the file path without its extension, and that path is **one segment**:
 * `hello-world`, never a nested `2026/hello-world` — entries are flat, and a file
 * in a subdirectory fails the build rather than becoming `/blog/2026/hello-world`
 * (`docs/CONTENT.md`). That id is the slug used in URLs and by
 * `src/lib/content/**`, so renaming a file changes its URL and nothing else. A
 * frontmatter `slug` key is tolerated only when it is empty, or exactly that id;
 * the loader refuses any other value and names the file (§5).
 */
const blog = defineCollection({
  loader: auditedMarkdownLoader({ pattern: ['**/*.md', '**/*.mdx'], base: './src/content/blog' }),
  schema: blogFrontmatterSchema,
});

const projects = defineCollection({
  loader: auditedMarkdownLoader({
    pattern: ['**/*.md', '**/*.mdx'],
    base: './src/content/projects',
  }),
  schema: projectFrontmatterSchema,
});

export const collections = { blog, projects };
