# Writing content

How an article or project gets into the site, what the frontmatter must contain, and what the build
will refuse. The schemas themselves are the authority (`apps/web/src/lib/content/schemas.ts`,
`docs/ARCHITECTURE.md` §5); this file is the guide that matches them, and a change to one is a change
to the other.

Every rule below is enforced at build time. Nothing here is a convention you are trusted to remember:
`npm run build` fails on a missing field, an unknown key, an impossible date, a bad URL, or a draft
that is linked from a published page. Run `npm run verify` before you open a PR — that is the same
command CI runs (`format:check`, `lint`, `check`, `test`, `build`).

## Where content lives

| What | Path | URL |
| --- | --- | --- |
| Articles | `apps/web/src/content/blog/<slug>.mdx` (or `.md`) | `/blog/<slug>` |
| Projects | `apps/web/src/content/projects/<slug>.mdx` | `/projects/<slug>` |

The **file name is the URL**, without the extension: `dedupe-keys-that-survive-the-feed.mdx` is
`/blog/dedupe-keys-that-survive-the-feed`. Renaming a file changes the URL and nothing else — there is
no frontmatter `slug` field, and no redirect is generated for the old one.

**Entries are flat: one path segment, and that segment is the slug.** A file in a subdirectory
(`2026/hello-world.mdx`) does not become `/blog/2026/hello-world` — it fails the build, with the
entry's path and the reason, because the route is `/blog/[slug]` and a slug cannot carry a slash.
A dated or nested URL scheme would change the sitemap, the tag and category pages, `relatedPosts`
links and every canonical, so it is a product decision rather than an authoring habit; until one is
made, put the file at the top of `src/content/blog/` and let the date live in `publishedAt`.

MDX in git is the only source of truth for these two collections. Nothing else writes them, and they
are never mirrored to Firestore (`docs/ARCHITECTURE.md` §4).

## Article frontmatter

```yaml
---
title: 'Reading time is a guess — make it a documented guess'   # required, non-empty
description: 'Every site invents a words-per-minute number.'    # required, ≤ 200 characters
publishedAt: 2026-11-18                                         # required, a real calendar day
updatedAt: 2026-12-02                                           # optional, not before publishedAt
author: 'profause'                                              # required, non-empty
tags: ['content-pipeline', 'astro']                             # required; may be empty
category: 'content'                                             # required, non-empty
draft: false                                                    # optional; default true
coverImage: '/images/blog/reading-time.webp'                    # optional; site path or https URL
---
```

| Field | Type | Rules |
| --- | --- | --- |
| `title` | string | Required, trimmed, non-empty. The `<h1>` and the page title. |
| `description` | string | Required, 1–200 characters. The card text, the meta description and the search result body. |
| `publishedAt` | date | Required. `2026-11-18`, or a timestamp **with a zone** (`2026-11-18T10:30:00Z`). |
| `updatedAt` | date | Optional. Must not precede `publishedAt` (equal is fine). |
| `author` | string | Required, non-empty. Rendered as text; there is no author collection. |
| `tags` | string list | Required, may be `[]`. Each entry non-empty after trimming. |
| `category` | string | Required, non-empty. Free text — see *Taxonomy* below. |
| `draft` | boolean | Optional, **defaults to `true`**. A quoted `'true'` is rejected. |
| `coverImage` | string | Optional. A site-relative path (`/images/…`, not `//host/…`) or an absolute `http(s)` URL. |

Unknown keys are a build failure, not a warning: `coverimage` (lower-case `i`) fails the build. The
schema is a `strictObject`, so a field you invent is an error until it is added to the schema.

Nothing else in the frontmatter is read. `seo:`, `layout:`, `sidebar:` and similar are rejected.

## Project frontmatter

```yaml
---
title: 'Review desk'
summary: 'Scheduled ingestion, dedupe and an approval queue.'
stack: ['TypeScript', 'Cloud Functions']     # required, at least one entry
repoUrl: 'https://github.com/…'              # optional, http(s) only
liveUrl: 'https://profause.online'           # optional, http(s) only
startDate: 2026-03-01                        # required
endDate: 2026-06-30                          # optional, not before startDate
featured: false                              # optional; default false
draft: false                                 # optional; default true
---
```

- `stack` must not be empty: a project with no stack is not an entry (decision D6).
- `repoUrl` and `liveUrl` are rendered as `Live site` and `Source` links **only when present and
  `http(s)`**. A missing field renders no link; a `javascript:`, `data:`, `ftp:`, `mailto:`,
  protocol-relative (`//host/…`) or scheme-less value fails the build rather than reaching an `href`.
- `featured: true` promotes the entry on the home page and first in `/projects`.

## Dates: the one rule worth reading twice

An unquoted YAML date that does not exist is **rolled forward by the parser before any schema runs**:
`publishedAt: 2026-02-30` becomes `Date(2026-03-02)`, and a schema that only sees dates cannot tell it
from an authored 2 March. So the build audits the raw frontmatter through Astro's own splitter and the
project's YAML parser, and reports the day as written:

```
Frontmatter date audit failed. Unquoted values reach the schema as a Date the YAML parser has already
reinterpreted, so these are checked as written:
  ./src/content/blog/entry.mdx:7 publishedAt: 2026-02-30 is not a real calendar day
```

Migrated from `docs/ARCHITECTURE.md` §5: *"A date that does not exist on the calendar is an author
error in every form the schema accepts, never a date that silently moves to another day."*

- **Date-only is the normal form**: `publishedAt: 2026-11-18`. Quoted or not, it means that day, UTC.
- **A timestamp needs a zone**: `2026-11-18T10:30:00Z` or `2026-11-18T10:30:00+02:00`. A zone-less
  timestamp (`2026-11-18T10:30:00`) is rejected: the file would not say which instant it means.
- Leap days are fine (`2028-02-29`); `2027-02-29` is not.
- A **YAML merge key** (`<<: {…}`) is refused with a message asking for the fields to be written
  plainly — a merged date is invisible to the audit, so it is failed closed rather than trusted.
- Formatting a date differently is not a way around this: the audit reads the value text the parser
  resolved, whatever syntax surrounds it.

## Drafts and publishing

`draft: true` (or omitting the field) means the entry **has no page at all**: it is filtered out of
listings, tag and category pages, the sitemap, the search index, and `getStaticPaths`, so its URL is a
404. There is no "preview URL" for a draft and no way to see it deployed.

The flow, in order:

1. **Write** the entry with `draft: true`. Build locally; the entry is not published.
2. **Review** it with `npm run dev -w apps/web` at `http://127.0.0.1:4321/blog/<slug>` after flipping
   `draft` to `false` locally — or read the MDX. Nothing on the deployed site shows a draft.
3. **Publish** by setting `draft: false` and merging to the default branch. The deploy rebuilds the
   site from git; publication *is* the build.
4. **Update** an article by editing the file and setting `updatedAt` to the day of the change. The
   article page shows it; `updatedAt` before `publishedAt` is a build failure.

A human does this. No script, function or scheduled job in this repository edits
`apps/web/src/content/**`, and `AGENTS.md` rule 9 forbids adding one that would publish on its own.
The news section's automatic ingestion is a different collection with a review queue; it never writes
here.

## Taxonomy

`category` and `tags` are free strings, not a closed list: a new one works with no code change, and a
typo becomes its own page rather than falling into an "other" bucket. Pages are derived from what
published entries use.

Terms currently in use:

- **Categories**: `backend` (1 article), `content` (1), `tooling` (1).
- **Tags**: `astro` (2), `content-pipeline` (2), `data-modelling` (1), `rss` (1), `typescript` (2),
  `ux` (1).
- **Stack** (projects, not a page): `Astro`, `Cloud Functions`, `Cloud Firestore`, `Firebase Hosting`,
  `RSS`, `Tailwind CSS`, `TypeScript`.
- **Projects**: `profause-web` (featured, live), `review-desk` (finished June 2026).

If you add a term, check it in a build: it gets a page at `/blog/tags/<slug>` or
`/blog/categories/<slug>` automatically, and `/blog/tags` lists everything. Two spellings that fold to
the same ASCII slug merge into one page (`C#` and `C++` both become `c`), and the most-used spelling
becomes the label. A term with no ASCII left (`日本語`) gets a stable digest slug (`term-77710a`) rather
than a shared fallback.

Term slugs and the search box fold text the same way — one function, `apps/web/src/lib/content/fold.ts`
(NFKD, drop combining marks, lowercase) — so `déjà vu` and `deja vu` reach the same tag page *and* the
same search result. Sharing it is not tidiness: before, it was two identical copies, and the search
tests' accented fixtures were all `U+0300`/`U+0301`, so narrowing or widening the mark range would have
passed every search test while changing what a query matches. `fold.test.ts` now pins six pairs through
both public APIs (`termSlug` and `searchIndex`), which is the assertion that survives someone pasting a
second copy in a year.

Two behaviours you could file as bugs, both intended:

- **The dropped mark range is diacritical-only** (`U+0300–U+036F`). Marks outside it — `U+0483`,
  Devanagari matras, some combining symbols — survive the fold, so a letter with such a mark and the
  same letter without it remain two terms. Widening the range would rename existing tag URLs, which is
  a decision, not a tidy-up.
- **`C#` and `C++` share the slug `c`** (both lose their symbols in the URL step), so they are one tag
  page, while search keeps `+` and `#` in its tokens, so a `c++` query does not match a `C#` article.
  The slug is a page identity; the query is a text match, and they are allowed to differ.

## Images

There is no upload pipeline and no image service: images are files in `apps/web/public/` and are copied
to the built site unchanged.

1. Put the file under `apps/web/public/images/blog/` (articles) or `apps/web/public/images/projects/`,
   named after the entry's slug.
2. Reference it from `coverImage` as a site path: `/images/blog/reading-time.webp` — leading slash,
   no host. An absolute `https://` URL is also accepted for an externally hosted image.
3. Use WebP or AVIF at roughly 1600×900 for a cover; the file is served as-is, so the size you commit
   is the size a reader downloads.

Two limits worth knowing now:

- **No page renders `coverImage` yet.** The field is validated and available on every entry; the card
  and article-header image is a presentation change in Frontend's lane, not a content one. A
  `coverImage` you add today is checked and stored by the build and appears nowhere on the page.
- The social/OG image is the single site-wide `apps/web/public/og-default.png`, not per article
  (P2-08). Committing a per-article OG image has no effect yet.

## Editing in a browser

This is the only editor for the content collections. The site has no accounts and no sign-in
(ADR-006), and nothing on the deployed site writes content: articles and projects are edited on the
owner's machine and arrive through a commit, and news is edited out of band by a local tool, never
from a page. Nothing in this repository publishes on its own.

`npm run dev -w apps/web`, then `http://127.0.0.1:4321/keystatic` — a local-only Keystatic editor
(`apps/web/keystatic.config.ts`, `storage: { kind: 'local' }`). It is registered **only** when the
Astro CLI command is `dev`, so a production build never registers it and the public site never ships
it: `apps/web/scripts/verify/keystatic.mjs` fails the build if `dist/` contains a `/keystatic` route,
lists one in the sitemap, or emits code that mentions `keystatic`.

Either way — the editor, or an editing session in the MDX file itself — the loop is the same: change
the file, `npm run format` if the editor wrote it, `npm run verify` from the repo root, commit the
file, open a PR. A push deploys nothing; the build is the gate and the merge is the publication event.

Measured in a browser against this tree by doing it: the editor lists the 3 articles and 2 projects,
an article opens with its frontmatter fields and its body, the body being the MDX file's content
rather than a frontmatter key. Creating an entry writes `apps/web/src/content/blog/<slug>.mdx` and
editing one rewrites that file. The slug is the file name, so renaming the file is still how a URL
changes.

**What a save writes, and the one step it adds.** Measured from an entry created in the editor:
the title you type is written as `title: <your title>`, the file name is that title slugified
(`editor-create-probe-round-trip.mdx`), and the form writes **no `slug` key at all** — nothing in a
saved file defines the URL except the file name. `astro build` accepts the file exactly as written.
What a save does not do is put a blank line after the closing `---`: the body starts on the next
line, and `npm run format` is not a no-op on that, so `verify` stops at `format:check` until it runs.
The loop after an editor save is the same as after a hand edit: save, `npm run format`, `npm run
verify`, commit.

That last point is worth a second sentence, because the editor used to get it wrong. Its title input
was keyed to `slug`, so a **create** wrote `slug: <your title>` — and Astro's loader takes a truthy
frontmatter `slug` as the entry id, so the build refused the entry for not being stored under its
file name. The field is keyed to `title` now (`apps/web/keystatic.config.ts` says why in full), which
is why a create and an edit both round-trip. If your frontmatter ever shows a `slug:` line the editor
wrote, that is the regression coming back: delete the line and report it.

**Do not write `slug:` by hand.** In frontmatter the key is tolerated only when it is empty or
exactly the entry's id — the file name without its extension. Any other value fails the build naming
the file rather than silently moving the URL, because Astro's loader derives an entry's id from a
truthy frontmatter `slug` before it falls back to the path: the key would otherwise be a second
source of truth for the address. Renaming the file is how a URL changes.

## Checklist before a PR

```
npm run verify          # format, lint, type check, tests, build — all of it, from the repo root
```

- `draft` is what you intended, and `publishedAt` is the day it should read as.
- `description` is under 200 characters and reads as a sentence a search result can show.
- Every tag and category is spelled the way you want it to appear — that spelling is the page label.
- Links inside the body are `http(s)`; relative links start with `/`.
- If you renamed a file, nothing links to the old URL (there is no redirect).
