# profause-web — Architecture and Shared Contracts

Status: v1, 2026-12-10. Owner: profause. Maintained by the lead agent (Me).
Rule: this file and `docs/BACKLOG.md` are the single source of truth. Decisions are appended as ADRs; accepted ADRs are never rewritten — a new ADR supersedes them.

## 1. Constraints

- Public site is statically generated. SSR is introduced only where a concrete requirement cannot be met otherwise, and only with an ADR.
- Long-form content (blog, projects) is authored in Markdown/MDX and versioned in git.
- Collected news is stored in Firestore and is never published without a human approval step.
- Server secrets never reach a browser bundle. Firebase Admin SDK is never imported by `apps/web`.

## 2. Stack (fixed by the owner)

Astro · TypeScript (strict) · Tailwind CSS · MDX · Keystatic · GitHub Actions ·
Firebase Hosting · Authentication · Cloud Firestore · Cloud Functions · Storage.

Versions are whatever `npm` resolves at install time and are pinned by `package.json` + `package-lock.json`; the Phase 1 report states the resolved versions. No floating `^` ranges in production dependencies without lead approval.

## 3. Repository layout

Root: `/Users/profause/Workspace/profause-web` (this is the repository; the `engineering-website/` name in `PLAN.md` is not a directory level).

```
apps/web/            Astro app: public site + /admin dashboard
  src/components/    shared UI primitives (one owner)
  src/layouts/
  src/pages/         public routes; src/pages/admin/** = dashboard routes
  src/content/       MDX: blog/ and projects/ (git source of truth)
  src/content.config.ts
  src/lib/firebase/  browser SDK init only
  src/lib/content/   content loading, reading time, related
  public/
apps/functions/      Cloud Functions (Node/TS), bundled with esbuild
  src/auth/ src/news/ src/storage/ src/index.ts
packages/shared/     types + zod schemas shared by web and functions
docs/                ARCHITECTURE.md, BACKLOG.md, DEPLOYMENT.md, ADRs
firebase.json  firestore.rules  firestore.indexes.json  storage.rules
keystatic.config.ts  package.json  README.md  AGENTS.md
```

## 4. Content boundaries (non-negotiable)

| Content | Source of truth | Written by | Read by |
|---|---|---|---|
| Blog articles, projects | MDX in git | Keystatic (git commit via GitHub API) or a local editor + PR | Astro at build time |
| Collected news, review state, review history | Firestore | Cloud Functions (collection) and the admin dashboard (review actions) | Admin dashboard; public site via build snapshot (ADR-002) |
| Admin identities | Firebase Authentication + custom claim `admin` | Set out-of-band (script/console), never by a client | Security rules, Functions |

Do not build a second article store in Firestore, and do not write editorial records into git. The two systems meet only at (a) the build-time news snapshot and (b) links between a news item and an article.

## 5. Shared contracts — `packages/shared`

These are the interfaces Agents 3, 4 and 5 integrate against. TypeScript is the source of truth; a matching zod schema is required for every runtime boundary (Firestore docs, HTTP handlers, scheduled jobs, build scripts). Changes require lead approval and a note in the phase report.

**Optional properties are declared `T | undefined` in the implementation** (e.g. `slug?: string | undefined`) even though this block writes them as `slug?: string`. Every workspace compiles with `exactOptionalPropertyTypes: true`, zod's parse output types an optional key as `T | undefined`, and Firestore returns absent fields as `undefined`. Declaring it keeps `newsItemSchema.parse(...)` assignable to `NewsItem`, which the Phase 4 repository layer relies on; without it `tsc` reports TS2375. This is a type-level clarification, not a change to the contract's meaning.

```ts
export type NewsStatus = "pending_review" | "approved" | "rejected" | "published";

export type NewsCategory =
  | "backend" | "frontend" | "devops" | "ai-ml" | "security"
  | "databases" | "architecture" | "mobile" | "tools" | "other";

export interface NewsItem {
  id: string;
  title: string;
  description: string;        // feed summary, plain text, max 500 chars
  originalUrl: string;        // exactly as it appeared in the feed
  canonicalUrl: string;       // normalized URL, unique key for dedupe
  fingerprint: string;        // sha256(canonicalUrl) — dedupe + stable id
  sourceId: string;
  sourceName: string;         // denormalized for display
  category: NewsCategory;
  tags: string[];
  publishedAt: string;        // ISO 8601, from the feed
  collectedAt: string;        // ISO 8601
  status: NewsStatus;
  slug?: string;              // required once status === "published"
  summary?: string;           // editor-written, overrides description in UI
  reviewedAt?: string;
  reviewedBy?: string;        // admin uid
  updatedAt?: string;
}

export type ReviewAction =
  | "approve" | "reject" | "edit" | "publish" | "unpublish";

export interface ReviewEvent {
  id: string;
  newsItemId: string;
  action: ReviewAction;
  actorUid: string;
  actorEmail: string;
  at: string;                 // ISO 8601
  note?: string;
  changes?: Record<string, { before: unknown; after: unknown }>;
}

export interface NewsSource {
  id: string;
  name: string;
  feedUrl: string;
  enabled: boolean;
  categories: NewsCategory[];
  lastFetchedAt?: string;
  lastStatus?: "ok" | "error";
  lastError?: string;
}

export interface AdminClaims { admin: true }
```

Article frontmatter (blog) and project frontmatter are defined once, in `apps/web/src/content.config.ts`, and documented in `docs/CONTENT.md` by Agent 3:

```yaml
# blog
title: string          # required
description: string    # required, <= 200 chars
publishedAt: date      # required
updatedAt: date        # optional
author: string         # required
tags: string[]         # required
category: string       # required
draft: boolean         # default true
coverImage: string     # optional
# projects
title, summary, stack[], repoUrl?, liveUrl?, startDate, endDate?, featured, draft
```

Invariants enforced in schemas and rules:

1. `canonicalUrl` is unique across the collection; a duplicate feed URL never creates a second document.
2. New items are written only with `status: "pending_review"`. Nothing in the ingestion path may set `approved` or `published`.
3. `status: "published"` requires `slug`.
4. `ReviewEvent` documents are append-only and never updated or deleted.
5. Public reads are limited to `status === "published"` items and published sources metadata.

## 6. Environment contract

| Name | Where | Public? | Notes |
|---|---|---|---|
| `PUBLIC_FIREBASE_API_KEY` … `PUBLIC_FIREBASE_APP_ID` | `apps/web` build | yes (browser by design) | Firebase web config; safe to expose, still supplied by env, not hardcoded |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | CI build step only | **no** | Used by the news snapshot build script; never in `apps/web` |
| `FUNCTIONS_*` secrets | Functions runtime | **no** | Firebase Secret Manager params; declared in code |
| News source list | Firestore `sources` collection | n/a | Not env — editable from the dashboard |

`apps/web/src/lib/env.ts` validates public vars with zod and fails the build naming the missing variable. `.env.example` is generated from the schema and a test asserts the two stay in sync. `.env*` is git-ignored except `.env.example`.

## 7. Security invariants

- Admin SDK import is allowed only in `apps/functions` and in CI build scripts. A test greps `apps/web` for it.
- Firestore: public `read` only on published news; every write requires `request.auth.token.admin == true`; `reviewEvents` is create-only for admins.
- Storage: writes require the admin claim, with content-type and size limits; public reads only for objects referenced by published content.
- Admin UI is not a security boundary; rules are.
- No client-writable `role`/`isAdmin` field. Authorization is the custom claim.
- Ingested content is untrusted text: escape it, sanitize any HTML, never render feed HTML raw.
- `PLAN.md` §6 rules apply to every agent (see `AGENTS.md`).

## 8. ADRs

### ADR-001 — Public site static; how the browser-based CMS is served
**Status:** accepted (2026-12-10), revisitable in Phase 3.
Astro runs with `output: 'static'`. Keystatic runs in **local mode** during development, so the owner can edit MDX in a browser against their working copy; commits and PRs carry the content to production. A deployed `/keystatic` route would require SSR or Keystatic Cloud and is **out of scope until the owner chooses it** (see owner decisions in `docs/BACKLOG.md` §9). Consequence: the deployed admin surface in v1 is the Firestore-backed news dashboard (`/admin`), which needs no SSR.

### ADR-002 — How approved news reaches the public site
**Status:** proposed, decided in Phase 5 with lead approval.
Default: the news pages are generated from a build-time snapshot of `published` items (`.cache/news.json`, produced by a script with the CI service account), refreshed by a nightly scheduled rebuild and by a deploy dispatch fired when an item is published. Fallback if rebuild latency proves annoying: the news index fetches published items client-side from Firestore under public-read rules. Either way, nothing is public before `status === "published"`.

### ADR-003 — Monorepo tooling
**Status:** accepted.
npm workspaces (`apps/*`, `packages/*`) with one lockfile at the root. `packages/shared` builds to `dist/` with type declarations and an `exports` map. Cloud Functions are bundled with esbuild to a single `lib/index.js` so that workspace hoisting and deploy size cannot break deployment; `firebase.json` predeploy runs the build. `pnpm` is installed on the host but is not used.

**Deployable Functions manifest (measured constraint).** `apps/functions/package.json` names **no** workspace package in any dependency field, not even `devDependencies`: upload runs `npm install --omit=dev` in a copy of that directory, and npm still resolves the full tree including dev dependencies, so `@profause-web/shared: "*"` 404s against the registry and fails the deploy. `firebase-functions` is the only runtime dependency; `zod` and the shared contracts are `devDependencies`/workspace packages that esbuild inlines into `lib/index.js` at predeploy time. Phase 5 may `import` the shared contracts in Functions source — the bundle inlines them — but must never add them to the manifest. `apps/functions/src/deploy.test.ts` pins this.

### ADR-004 — Administrator authorization
**Status:** accepted.
One Firebase Auth project; administrators hold the custom claim `admin: true`, set by a documented script/console step (never by a client). Security rules and Functions check the claim. Optional allow-list of admin emails in Functions env is for bootstrapping only.

### ADR-005 — URL convention: clean URLs, no trailing slash
**Status:** accepted (2026-12-10).
Hosting serves `cleanUrls: true` with `trailingSlash: false`, so the public URL of a route is `/about`, never `/about/`. Astro is configured to match: `trailingSlash: 'never'` with `build: { format: 'file' }`, which emits `about.html` rather than `about/index.html`. With Astro's defaults every internal link would be canonicalised with a trailing slash that hosting then 301s away, so Phase 2's "no broken navigation links" criterion would only hold through a redirect per link. Measured on a probe tree in the hosting emulator: `/`, `/probe`, `/probe/nested` → 200 first hop; `/probe.html`, `/probe/`, `/probe/nested/` → 301 to the clean URL; each 301 resolves to 200 in one hop (no loop). Any future route that needs its own URL convention must keep that pair in agreement.
**Hosting emulator port:** `firebase.json` sets `hosting.port: 5050` because macOS AirPlay Receiver listens on 5000, which makes the default emulator port unusable on the owner's machine.
