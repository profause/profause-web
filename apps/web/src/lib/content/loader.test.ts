import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import type { LoaderContext } from 'astro/loaders';
import { auditedMarkdownLoader } from './loader';

/**
 * The loader is where the audit becomes a build failure, so its two failure paths are
 * pinned here: a content directory it cannot read, and a directory whose entries carry
 * a frontmatter problem.
 *
 * Both tests stop before `glob`'s own `load` runs, so they need no Astro build. The
 * third test does the opposite — a clean directory must get *past* the audit — and is
 * therefore judged by the error it fails with instead: any error but the audit's own.
 */

const temporaryDirectories: string[] = [];

function temporaryContentDirectory(files: Record<string, string>): URL {
  const root = mkdtempSync(join(tmpdir(), 'content-audit-'));

  temporaryDirectories.push(root);
  for (const [name, contents] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), contents);
  }

  return pathToFileURL(`${root}/`);
}

/**
 * The audit never touches `context` beyond `config.root`, so a minimal stand-in is
 * enough; the cast is the price of testing the loader without an Astro runtime.
 */
function contextFor(root: URL): LoaderContext {
  return { config: { root } } as unknown as LoaderContext;
}

function blogEntry(frontmatter: string): string {
  return `---\n${frontmatter}\n---\n\nBody.\n`;
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) rmSync(directory, { force: true, recursive: true });
});

describe('audited markdown loader', () => {
  it('names the missing content directory instead of surfacing a bare ENOENT', async () => {
    // Measured before this message existed: `ENOENT: no such file or directory,
    // scandir '…'`, which reads like a broken tool rather than missing content. The
    // throw stays — an audit that cannot read its input must not report "no problems"
    // — but an empty collection would build a site with no entries and pass every
    // check, so the message has to say which way the failure matters.
    const root = temporaryContentDirectory({});
    const loader = auditedMarkdownLoader({ pattern: ['**/*.mdx'], base: './blog' });

    await expect(loader.load(contextFor(root))).rejects.toThrow(
      /Cannot audit frontmatter dates: the content directory ".*\/blog" \(loader base "\.\/blog"\) is missing or unreadable/,
    );
    await expect(loader.load(contextFor(root))).rejects.toThrow(/fatal rather than skipped/);
  });

  it('refuses the collection when an entry has an impossible unquoted date', async () => {
    const root = temporaryContentDirectory({
      'blog/broken.mdx': blogEntry(
        "title: 'x'\ndescription: 'x'\nauthor: 'x'\ntags: []\ncategory: 'x'\ndraft: false\npublishedAt: 2026-02-30",
      ),
    });
    const loader = auditedMarkdownLoader({ pattern: ['**/*.mdx'], base: './blog' });

    await expect(loader.load(contextFor(root))).rejects.toThrow(
      './blog/broken.mdx:8 publishedAt: 2026-02-30 is not a real calendar day',
    );
  });

  it('names the entry when a file uses a root merge key (F18)', async () => {
    // Before this, the merge-key refusal was thrown from inside the audit for a file it
    // never named: the build log printed the message and then
    // `Location: …/frontmatter.ts:105:9`, the auditor's own source, so the author had to
    // guess which entry to fix. The path and line are the whole point of the test.
    const root = temporaryContentDirectory({
      'blog/merged.mdx': blogEntry(
        "<<: {title: 'x', description: 'x', author: 'x', tags: [], category: 'x', draft: true, publishedAt: 2026-02-30}",
      ),
    });
    const loader = auditedMarkdownLoader({ pattern: ['**/*.mdx'], base: './blog' });

    await expect(loader.load(contextFor(root))).rejects.toThrow(
      /\.\/blog\/merged\.mdx:2 Frontmatter uses a YAML merge key/,
    );
  });

  it('lets a clean directory through to the glob loader', async () => {
    // The positive control for the two above: this must NOT fail the audit. It fails
    // later, inside `glob`, because no Astro store is running here — so the assertion
    // is that the error is anything but the audit's.
    const root = temporaryContentDirectory({
      'blog/fine.mdx': blogEntry(
        "title: 'x'\ndescription: 'x'\nauthor: 'x'\ntags: []\ncategory: 'x'\ndraft: false\npublishedAt: 2026-11-18",
      ),
    });
    const loader = auditedMarkdownLoader({ pattern: ['**/*.mdx'], base: './blog' });

    const error: unknown = await loader.load(contextFor(root)).catch((reason: unknown) => reason);

    // It must be an error — the fake context has no collection store, so `glob`'s own
    // load fails on that — and it must not be the audit's.
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).not.toMatch(/frontmatter/i);
  });
});
