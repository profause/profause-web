import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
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
 * The loaders carry no `generateId`, so the entry id is the file path without its
 * extension (`hello-world`, or `2026/hello-world` for a nested file). That is the
 * slug used in URLs and by `src/lib/content/**`, so renaming a file changes its
 * URL and nothing else.
 */
const blog = defineCollection({
  loader: glob({ pattern: ['**/*.md', '**/*.mdx'], base: './src/content/blog' }),
  schema: blogFrontmatterSchema,
});

const projects = defineCollection({
  loader: glob({ pattern: ['**/*.md', '**/*.mdx'], base: './src/content/projects' }),
  schema: projectFrontmatterSchema,
});

export const collections = { blog, projects };
