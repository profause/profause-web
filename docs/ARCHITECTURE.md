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
Firebase Hosting · Cloud Firestore · Cloud Functions · Storage.

**No authentication** (owner decision, 2026-12-10; ADR-006). There is no Firebase
Authentication, no sign-in UI, no visitor account and no deployed administrative surface.
`firebase` (the browser SDK) is not a dependency of `apps/web`; `firebase-admin` is used only
by Cloud Functions and by the local editorial tool (ADR-003, amended). Editorial access is
out-of-band: a tool running on the owner's machine, never a route on the public site.

Versions are whatever `npm` resolves at install time and are pinned by `package.json` + `package-lock.json`; the Phase 1 report states the resolved versions. No floating `^` ranges in production dependencies without lead approval.

## 3. Repository layout

Root: `/Users/profause/Workspace/profause-web` (this is the repository; the `engineering-website/` name in `PLAN.md` is not a directory level).

```
apps/web/            Astro app: public site only (static output, no admin routes)
  src/components/    shared UI primitives (one owner)
  src/layouts/
  src/pages/         public routes
  src/content/       MDX: blog/ and projects/ (git source of truth)
  src/content.config.ts
  src/lib/content/   content loading, reading time, related, search
  public/
apps/functions/      Cloud Functions (Node/TS), bundled with esbuild
  src/news/ src/storage/ src/admin/ src/index.ts
    src/admin/app.ts  the Admin SDK app initialiser Functions use
tools/editorial/     local editorial CLI (Admin SDK); never deployed, never a Functions upload
  src/*.ts            list, show, approve, reject, publish, unpublish, edit, cover
packages/shared/     types + zod schemas shared by web and functions
docs/                ARCHITECTURE.md, BACKLOG.md, FIREBASE.md, CONTENT.md, DEPLOYMENT.md, ADRs
firebase.json  firestore.rules  firestore.indexes.json  storage.rules
keystatic.config.ts  package.json  README.md  AGENTS.md
```

## 4. Content boundaries (non-negotiable)

| Content | Source of truth | Written by | Read by |
|---|---|---|---|
| Blog articles, projects | MDX in git | Keystatic in local dev mode (or a local editor) + a commit/PR through GitHub | Astro at build time |
| Collected news, review state, review history | Firestore | Cloud Functions (collection, Admin SDK) and the local editorial CLI (review actions, Admin SDK) | Public site via build snapshot (ADR-002); the editorial CLI; the Firebase Console |
| Editorial identity | local config/env on the owner's machine | the person running the CLI | nothing — it is not an identity system (ADR-006) |

Do not build a second article store in Firestore, and do not write editorial records into git. The two systems meet only at (a) the build-time news snapshot and (b) links between a news item and an article. No browser client writes to Firestore or Storage: rules deny it, so every write is server-side (Functions) or out-of-band (the CLI / Console).

## 5. Shared contracts — `packages/shared`

These are the interfaces Agents 3, 4 and 5 integrate against. TypeScript is the source of truth; a matching zod schema is required for every runtime boundary (Firestore docs, HTTP handlers, scheduled jobs, build scripts). Changes require lead approval and a note in the phase report.

**Optional properties are declared `T | undefined` in the implementation** (e.g. `slug?: string | undefined`) even though this block writes them as `slug?: string`. Every workspace compiles with `exactOptionalPropertyTypes: true`, zod's parse output types an optional key as `T | undefined`, and Firestore returns absent fields as `undefined`. Declaring it keeps `newsItemSchema.parse(...)` assignable to `NewsItem`, which the Phase 4 repository layer relies on; without it `tsc` reports TS2375. This is a type-level clarification, not a change to the contract's meaning.

**URL fields are `http(s)` only.** `originalUrl`, `canonicalUrl` and `feedUrl` validate with `z.url({ protocol: /^https?$/i })`, not bare `z.url()`: zod's default accepts `javascript:`, `data:`, `file:` and `ftp:` (measured on zod 4.6.7), and these values come straight from untrusted RSS. A `javascript:` href rendered in Phase 2/4 is XSS on click, and a junk `canonicalUrl` poisons invariant 1 because it is the dedupe key. The schema gate is the first line; Phase 4 still renders outbound links only for `http(s)` values with `rel="noopener noreferrer"`.

```ts
export type NewsStatus = "pending_review" | "approved" | "rejected" | "published";

export type NewsCategory =
  | "backend" | "frontend" | "devops" | "ai-ml" | "security"
  | "databases" | "architecture" | "mobile" | "tools" | "other";

export interface NewsItem {
  id: string;
  title: string;
  description: string;        // feed summary, plain text, max 500 chars
  originalUrl: string;        // exactly as it appeared in the feed, http(s) only
  canonicalUrl: string;       // normalized URL, unique key for dedupe, http(s) only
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
  coverImage?: string;        // editor-set, editorial and mutable; the same narrowing as the blog cover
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
  actorUid: string;           // operator id declared by the CLI from EDITORIAL_OPERATOR; not authenticated
  actorEmail: string;         // operator email from the same env value; not authenticated
  via?: "editorial-cli" | "console";  // how the event was written (ADR-006); absent on pre-2026-12-10 events
  at: string;                 // ISO 8601
  note?: string;
  changes?: Record<string, { before: unknown; after: unknown }>;
}

export interface NewsSource {
  id: string;
  name: string;
  feedUrl: string;            // http(s) only
  enabled: boolean;
  categories: NewsCategory[];
  lastFetchedAt?: string;
  lastStatus?: "ok" | "error";
  lastError?: string;
}
```

`AdminClaims` is gone with ADR-004: nothing in the system reads a claim any more.

Article frontmatter (blog) and project frontmatter are defined once, in `apps/web/src/lib/content/schemas.ts` (pure zod), and wired to the collections by `apps/web/src/content.config.ts`, which stays a loader-only wiring file; they are documented in `docs/CONTENT.md` by Agent 3:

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

Four documented narrowings inside that shape, approved 2026-12-10. They constrain values, never a field's type or presence: `coverImage` is a site-relative path (`/…`, not `//…`) or an absolute `http(s)` URL; `repoUrl` and `liveUrl` are `http(s)` only, like every other URL field in this section; `updatedAt` must not precede `publishedAt`, and `endDate` must not precede `startDate` (equality is allowed); `featured` defaults to `false` and `draft` to `true`, so an entry that omits a flag is unpublished and un-promoted. A date that does not exist on the calendar (`2026-02-30`) is an author error in every form the schema accepts, never a date that silently moves to another day. That rule is enforced twice and both halves are load-bearing: the schema validates what reaches it, and a source audit runs before it, reading the frontmatter through Astro's own splitter and this project's YAML parser (`extractFrontmatter` plus `parseDocument` with the `timestamp` tag, `merge` and the core schema) and reporting every root-mapping scalar the parser resolved to a `Date` whose written text is not a real calendar day — because YAML has already rolled the day by the time the schema sees it. The audit keeps no line model of its own, by design: every shape it once tried to recognise as text (a flow mapping, a value on the next line, a tag, an anchor, a quoted key, an EOF fence, a trailing space) was a shape that built green with the wrong day. A root merge key (`<<:`) is a build failure rather than an accepted spelling, because a merged field is invisible to a walk of root items while `merge: true` still delivers it to the schema.

**`slug` is a tolerated key in article and project frontmatter** (added 2026-12-10 with P3-04; `docs/BACKLOG.md` §5). Keystatic 0.6 requires a slug field in every collection, so the browser editor cannot be configured without one — but the field is keyed `title` (`slugField: 'title'`, F61), which is what keeps the typed title out of a key that defines the address. Measured: a `slug`-keyed field serialises the raw name (`slug: Editor save probe` for a file `editor-save-probe.mdx`) because `fields.slug(…).serializeWithSlug` returns `value: name`, and `glob`'s default `generateId` then takes that truthy value as the entry id — the entry is served where the key says, not where the file is. The tolerance below remains for a file written by hand or by an older editor, and the rule is what stops such a key becoming a URL. `slug` is an optional string in both schemas. A `slug` that is present and non-empty must be exactly the entry's id — the file path minus its extension, which stays one path segment (§4) — or the build fails naming the file; an empty string — what a save writes when its name input is empty — is dropped from the parsed entry, so no consumer ever sees a second source of truth for a URL; an absent key is the ordinary case; a non-string is a schema error. The equality rule is enforced where the id exists, in the audited loader that already carries the date audit, because the schema is a pure function of the frontmatter and never sees the file name — and a control that removes the equality check must fail the mismatch row alone. Authoring `slug` by hand does not rename an entry: the id still comes from the file name and a disagreement is an error rather than a precedence rule. Nothing in the site reads `slug`; URLs, canonical URLs, sitemap entries and related links are all derived from the id.

Blog `category` is a free string by design and is **not** the `NewsCategory` union: that union is a classifier's label set attached to untrusted feed items, and tying editorial sections to it would couple the blog to the ingestion taxonomy. Category pages are derived from the terms the entries actually use, and the terms in use are listed in `docs/CONTENT.md`.

Invariants enforced in schemas and rules:

1. `canonicalUrl` is unique across the collection; a duplicate feed URL never creates a second document.
2. New items are written only with `status: "pending_review"`. Nothing in the ingestion path may set `approved` or `published`.
3. `status: "published"` requires `slug`.
4. `ReviewEvent` documents are append-only and never updated or deleted.
5. Public reads are limited to `status === "published"` items and published sources metadata.

## 6. Environment contract

| Name | Where | Public? | Notes |
|---|---|---|---|
| `FIREBASE_SERVICE_ACCOUNT_JSON` | CI build step, and the local editorial CLI | **no** | Used by the news snapshot build script and by `tools/editorial`; never in `apps/web`, never committed |
| `FUNCTIONS_*` secrets | Functions runtime | **no** | Firebase Secret Manager params; declared in code |
| `EDITORIAL_OPERATOR` | the owner's machine, for `tools/editorial` | **no** | `name <email>`, recorded on each `ReviewEvent` as `actorUid`/`actorEmail`; self-asserted, not authenticated (ADR-006) |
| News source list | Firestore `sources` collection | n/a | Not env — seeded by ingestion defaults or the console |

`apps/web` has **no** runtime environment of its own: with the browser SDK gone there is no public Firebase config, and `apps/web/src/lib/env.ts` is what remains of the **contract** — an empty `publicEnvKeys` with no schema behind it. It is a list and not an empty zod object on purpose: an empty schema answers `success: true` while stripping every key, so a later lane's `parse(import.meta.env)` would validate nothing and *look* as if it had. Nothing reads the module in production, there is no parse surface left to call by mistake, and `env.example.test.ts` is its only consumer. `.env.example` is **compared against** that list by a test, not generated from it (`apps/web/src/lib/env.example.test.ts`: the template's `PUBLIC_*` lines must equal the empty list, and the whole file must carry exactly the variables whose readers exist in this tree or that a lane in the plan is contracted to add — today `FIREBASE_SERVICE_ACCOUNT_JSON` for the CI snapshot and `tools/editorial`, and `EDITORIAL_OPERATOR` for the CLI, whose reader lands with P4R-03. A planned reader is a contract and the exact-set pin is what keeps it visible; a deleted reader is a trap, and neither can come back quietly), so a key added on one side and not the other, or a line whose reader was deleted, fails `verify` rather than drifting. `.env*` is git-ignored except `.env.example`.

## 7. Security invariants

- Admin SDK import is allowed only in `apps/functions`, `tools/editorial` and CI build scripts. A test greps `apps/web` for it, and `tools/editorial` is never uploaded by `firebase deploy`.
- Firestore: public `read` only on `status === "published"` news and enabled source metadata; **every** client write is denied, with or without a token, because there is no authentication (ADR-006). Writes arrive through the Admin SDK, which bypasses rules.
- Storage: client writes are denied; only `news/covers/**` is publicly readable, and a cover is uploaded by the CLI with content-type and size limits enforced by the CLI *and* the rules. Known limitation (unchanged): a draft's cover is readable by anyone who knows its URL, because rules cannot read Firestore.
- There is no client-side authorization to get wrong: no claim, no session, no role field, no admin route. The absence is enforced by rules, and the rules tests prove denial rather than success.
- Ingested content is untrusted text: escape it, sanitize any HTML, never render feed HTML raw.
- `PLAN.md` §6 rules apply to every agent (see `AGENTS.md`).

## 8. ADRs

### ADR-001 — Public site static; how the browser-based CMS is served
**Status:** accepted (2026-12-10), revisitable in Phase 3; **amended 2026-12-10 by ADR-006** — the dashboard consequence below no longer holds, since no administrative surface is deployed at all.
Astro runs with `output: 'static'`. Keystatic runs in **local mode** during development, so the owner can edit MDX in a browser against their working copy; commits and PRs carry the content to production. A deployed `/keystatic` route would require SSR or Keystatic Cloud and is **out of scope until the owner chooses it** (see owner decisions in `docs/BACKLOG.md` §9). Consequence: the deployed admin surface in v1 is the Firestore-backed news dashboard (`/admin`), which needs no SSR.

### ADR-002 — How approved news reaches the public site
**Status:** proposed, decided in Phase 5 with lead approval.
Default: the news pages are generated from a build-time snapshot of `published` items (`.cache/news.json`, produced by a script with the CI service account), refreshed by a nightly scheduled rebuild and by a deploy dispatch fired when an item is published. Fallback if rebuild latency proves annoying: the news index fetches published items client-side from Firestore under public-read rules. Either way, nothing is public before `status === "published"`.

### ADR-003 — Monorepo tooling
**Status:** accepted.
npm workspaces (`apps/*`, `packages/*`) with one lockfile at the root. `packages/shared` builds to `dist/` with type declarations and an `exports` map. Cloud Functions are bundled with esbuild to a single `lib/index.js` so that workspace hoisting and deploy size cannot break deployment; `firebase.json` predeploy runs the build. `pnpm` is installed on the host but is not used.

**Deployable Functions manifest (measured constraint).** `apps/functions/package.json` names **no** workspace package in any dependency field, not even `devDependencies`: upload runs `npm install --omit=dev` in a copy of that directory, and npm still resolves the full tree including dev dependencies, so `@profause-web/shared: "*"` 404s against the registry and fails the deploy. `firebase-functions` is the only runtime dependency; `zod` and the shared contracts are `devDependencies`/workspace packages. Phase 5 may `import` the shared contracts in Functions source — esbuild bundles whatever the entry point reaches, so they are inlined **once they are imported** — but must never add them to the manifest. `apps/functions/src/deploy.test.ts` pins this.

**Amendment 2026-12-10 (lead):** a second runtime dependency is allowed — `firebase-admin`, externalised in `apps/functions/scripts/build.mjs` and declared in `dependencies` with an exact version. Its *original* justification (exporting the `bootstrapAdminClaim` recovery callable) is dead: **P4R-04 deleted that callable with the rest of the authentication**, so the reason now lives in ADR-006 §5 below — ingestion, the snapshot build and the CLI still need the Admin SDK, and that is what the declaration carries. The measured half of the original reasoning still holds: whether the Cloud Functions Node 22 runtime provides `firebase-admin` on its own is **not** verified on this host (nothing here can deploy), so declaring it is what removes the assumption rather than restating it. `apps/functions/src/deploy.test.ts` pins the set exactly: runtime dependencies are `firebase-functions` and `firebase-admin`, both externalised, neither a workspace package; a third dependency or an external that is not declared fails the test. Bundling `firebase-admin` into `lib/index.js` is still forbidden — it resolves optional native modules at runtime and the bundle must stay small.

**Measured state at Phase 1 (do not read the above as already exercised):** `src/index.ts` exports only `health`, so `apps/functions/lib/index.js` is 2 316 bytes and contains neither `zod` nor the shared contracts. The inlining property is unexercised until Phase 5 imports them; when it does, prove the bundle is still self-contained with the same copy + `npm install --omit=dev` + `require(lib/index.js)` check, not by reading esbuild's configuration.

**`.astro` is inside both gates.** `eslint` (flat config) and `prettier` cover `.astro` — Phase 2–4 write almost nothing else, and a gate that silently skips the dominant file type reports success on files it never parsed. Measured consequence of getting it wrong, all three of which looked like "clean" before the fix: `format:check` exited 0 on a mis-formatted component (prettier had no `.astro` parser at all); `--print-config` showed 9 `astro/*` rules but **zero** `@typescript-eslint/*` rules, because the plugin's processor yields one unnamed block that `**/*.ts`-scoped configs never match (frontmatter is parsed in place, so the TS configs are scoped to `**/*.astro`); and the core `eslint:recommended` rules reached JS/TS but not frontmatter, so `debugger;` or `if (a = b)` passed `verify`. A clean file and an unlinted file produce identical output, so every one of these is checked by a negative control, never by a green run.

### ADR-004 — Administrator authorization
**Status:** **superseded 2026-12-10 by ADR-006 (no authentication).** Kept as the record of what was built and removed; nothing below is in force. The custom claim, the Google provider, the single administrator and the console step are all gone with the dashboard.
One Firebase Auth project; administrators hold the custom claim `admin: true`, set by a documented script/console step (never by a client). Security rules and Functions check the claim. Optional allow-list of admin emails in Functions env is for bootstrapping only.

**Sign-in method (owner decision, 2026-12-10): Google.** The admin signs in with a Google account through the Firebase Auth Google provider; there is no email/password path, so there is no password reset, no password policy and no credential-stuffing surface to own. The provider must be enabled on project `profause-web` and `profause.online` added to the authorized domains — a console step, since the CLI on this host cannot manage identity providers. Being able to sign in with Google grants nothing: authorization is still the `admin` claim, and P4-01 must show a signed-in non-admin getting "not authorized" and no data.

**Administrators (owner decision, 2026-12-10): `profause@gmail.com`, one account.** The claim is set on that UID by the documented script or console step; the address is listed here as the decision record but belongs in env/config at runtime, never hardcoded into application source, a rule or a client bundle. Two consequences the lane must handle rather than assume away: the owner's own account is also the one the Firebase CLI is authenticated as on this host, so a local script that borrows CLI credentials can set the claim without proving the admin-only path works — prove it in the emulator with a minted token instead; and a single administrator means a lost Google account is a locked dashboard, so the bootstrap allow-list in Functions env exists precisely for recovery and must be documented in the deploy notes.

### ADR-005 — URL convention: clean URLs, no trailing slash
**Status:** accepted (2026-12-10), amended (2026-12-10, after audit) — emit `route/index.html`, not `route.html`.
Hosting serves `cleanUrls: true` with `trailingSlash: false`, so the public URL of a route is `/about`, never `/about/`. Astro is configured to match: `trailingSlash: 'never'` with `build: { format: 'directory' }`, which emits `about/index.html`. Measured on a probe tree in the hosting emulator: `/`, `/probe`, `/probe/nested` → 200 first hop; `/probe/index.html`, `/probe/`, `/probe/nested/` → 301 to the clean URL; each 301 resolves to 200 in one hop (no loop).

**Why `directory` and not `file`** (the amendment). The first version of this ADR chose `format: 'file'`, which emits `about.html`; the public URL table was identical, so it looked correct. It was not: with `format: 'file'` the *build-time* URL Astro itself derives points at the file, not at the served URL. Measured on the same probe tree, `Astro.url` inside the page:

```
format: 'file'       dist/probe.html              Astro.url.pathname → /probe.html
                     dist/probe/nested.html       → /probe/nested.html
format: 'directory'  dist/probe/index.html        Astro.url.pathname → /probe
                     dist/probe/nested/index.html → /probe/nested
```

`/probe.html` is a URL hosting answers with a 301, so every canonical, `og:url`, breadcrumb or `aria-current` comparison derived from `Astro.url` would have pointed at a redirect, and `/blog` vs `/blog.html` comparisons would never match. Nothing consumed it in Phase 1, which is why the gate passed. `format: 'directory'` keeps the same public URL table *and* makes `Astro.url` the served URL, so the rule four lanes depend on is enforced by configuration rather than remembered. Astro emits no warning or error for `trailingSlash: 'never'` with `format: 'directory'`.

**`site` is `https://profause.online` (owner decision, 2026-12-10: apex).** P2-08 sets it in `apps/web/astro.config.*` and every canonical, `og:url` and sitemap entry derives from it; no page may derive a canonical from `Astro.url` alone, because `site` is what makes `Astro.url.href` absolute. `www.profause.online` and `.html` forms must redirect to the apex at the hosting layer — a canonical that points at a redirect is the F-series defect again.

Any future route that needs its own URL convention must keep the hosting pair and the Astro emit format in agreement.
**Hosting emulator port:** `firebase.json` sets `hosting.port: 5050` because macOS AirPlay Receiver listens on 5000, which makes the default emulator port unusable on the owner's machine.

### ADR-006 — No authentication; editorial access is out-of-band
**Status:** accepted (owner decision, 2026-12-10). Supersedes ADR-004 and amends ADR-001 and ADR-003.

**The decision, in the owner's words:** the public website must work without anyone logging in, registering or holding an account. It must not implement authentication at all.

**What is removed** (deleted, not feature-flagged — a guard that can be switched back on is a guard nobody removed):

- Firebase Authentication as a product dependency of this repository: the Google provider set-up, the `admin` custom claim, the claim-setting script and the bootstrap recovery callable, the Auth emulator configuration, and the auth-emulator tests.
- Every route and module that existed only to serve an authenticated user: `apps/web/src/pages/admin/**`, `apps/web/src/lib/admin/**`, `apps/web/src/lib/firebase/client.ts`, and the tests under `apps/web/tests/admin/**`.
- `firebase` (the browser SDK) as a dependency of `apps/web`. Public pages are statically generated and read git at build time; nothing in the browser talks to Firebase.
- `PUBLIC_FIREBASE_*` from the environment contract and from the build-time validation.
- `AdminClaims` from `packages/shared`.

**What replaces the dashboard.** Editorial operations move to `tools/editorial`, a local CLI that authenticates with a service account on the owner's machine and calls the Admin SDK directly. It is the only code path that writes `status: "approved" | "rejected" | "published"`, and it validates every document against `packages/shared` before writing. Commands: `list` (by status), `show`, `approve`, `reject`, `publish` (sets `slug` and `publishedAt`), `unpublish`, `edit` (`summary`, `tags`, `category`, `coverImage`), `cover` (upload an image to `news/covers/{id}/`), and `sources` (enable/disable, seed a feed). Each state change appends a `ReviewEvent`; nothing updates or deletes one. The Firebase Console remains a documented fallback for a hand edit, and it is a *worse* path in two respects that must be stated where it is recommended: a Console write bypasses the CLI's validation, so a Console-published item can lack a slug; and **no Console operation produces a `reviewEvents` document by itself**, so a hand edit leaves no trail unless the operator writes the event document there by hand (`via: "console"`, below).

**Security posture, and why it is simpler than before.** With no `request.auth` there is no token to forge, no claim to escalate, no session to fix, and no client-side authorization to mistake for a boundary. Firestore rules allow public `get`/`list` only for `status == "published"` news and enabled source metadata, and deny **every** write, unconditionally — a rule that reads `allow write: if false` cannot be tricked. Storage rules allow public read only under `news/covers/**` and deny all writes. Functions and the CLI write with the Admin SDK, which bypasses rules by design; the invariants therefore live in three places, each with its own test: the schemas (shape and narrowing), the CLI and ingestion code (state transitions, `pending_review` on create, `published` requires `slug`, append-only events), and the rules (nothing client-side, published-only reads).

**Consequences, stated rather than discovered later.**

1. **Invariants 4 and 5 change owner.** Append-only `reviewEvents` and admin-only writes were rules tests; the rules half is now trivially true (`allow write: if false`) and the real enforcement is that the only writers are Admin SDK code in this repository. A test must assert that the ingestion path creates `pending_review` and that no ingestion path sets `approved`/`published`, and the CLI must be the only module importing the publish transition.
2. **`ReviewEvent.actorUid`/`actorEmail` are self-asserted.** They come from `EDITORIAL_OPERATOR` in the CLI's environment, so a review history is a record of what the owner's machine declared, not of an authenticated identity. `via` records which writer produced the event: `editorial-cli` is the only value the CLI writes, and `console` marks an event document **hand-written** in the Console — no Console path writes one automatically, so that value records a deliberate act by the operator, not a captured one. The old rule "an event may not be attributed to another administrator" is gone because there was never a second administrator; the new statement is "an event records who ran the command".
3. **The public-read surface is the whole attack surface.** Published-only reads mean an unauthenticated list query without a `status == "published"` filter is denied as a whole; the rules tests keep that row and drop the token-minting rows they no longer have anything to prove.
4. **A draft's cover is publicly readable by URL.** Unchanged limitation: Storage rules cannot read Firestore, so a cover under `news/covers/` is readable before its item is published. Closing it needs a publish-time copy to a public prefix or a signed URL, which is not built. Recorded here because removing the dashboard removed nothing about it.
5. **`firebase-admin` stays a runtime dependency of `apps/functions`** (ADR-003 amended). Its justification changes rather than disappears: the bootstrap callable that first justified declaring it is deleted, while ingestion, the snapshot build and the CLI still need the Admin SDK. `deploy.test.ts` keeps pinning the two-package set.
6. **ADR-002 is unchanged and gets simpler.** The build-time snapshot still carries published items to the static site; the client-side-fetch fallback remains available precisely because a published read now needs no token at all. Nothing public moves to `approved`.
7. **F21's admin half closes by deletion.** The `/admin` landmark violations and its indexing instructions have no subject once the route is gone; the gate keeps the artefact-derived sitemap rule, and `/admin` is removed from the sitemap filter and from `robots.txt` rather than left as a stale exclusion.
8. **A stale branch is not a design.** `feat/phase4-firebase` and its descendants stay in history as the record of what was built; no lane may reintroduce an auth module "because it exists".
