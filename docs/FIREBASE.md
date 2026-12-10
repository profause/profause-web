# Firebase: data model, security rules and editorial access

Status: Phase 4 (2026-12-10). Owner of this document: lane L4 (Firebase).

**Superseded in part 2026-12-10 by ADR-006 (no authentication).** Everything below that
describes the `admin` custom claim, the signed-in/not-signed-in columns, the claim-setting
script, the bootstrap callable, the Auth emulator and the dashboard is the record of what
Phase 4 built and Phase 4R removes. In force: public reads are published-only, **every**
client write is denied, and the writes come from the Admin SDK (Functions and
`tools/editorial`). §3, §4 and §5 are rewritten by P4R-02/P4R-03/P4R-04 before this phase
closes; do not follow a claim instruction from this file in the meantime.

It documents what this repository deploys: `firestore.rules`, `firestore.indexes.json`,
`storage.rules`, the editorial access path and the emulator commands. Contracts live in
`docs/ARCHITECTURE.md` §5; this file does not restate them, it says how they are stored and
enforced.

## 1. Collections

Firestore is the source of truth for collected news and review records only
(`docs/ARCHITECTURE.md` §4). Articles and projects stay in MDX.

| Path | Document id | Written by | Read by |
|---|---|---|---|
| `news/{newsId}` | `NewsItem.id` | Phase 5 ingestion (Admin SDK), dashboard edits | dashboard (all), public (published only) |
| `sources/{sourceId}` | `NewsSource.id` (a slug such as `src-astro`) | dashboard | dashboard (all), public (enabled only) |
| `reviewEvents/{eventId}` | `ReviewEvent.id` | dashboard (append only) | dashboard |

**Document id equals the contract's `id` field**, and the rules reject a create whose `id`
disagrees with its path. Phase 5 creates a `news` document with `newsId = fingerprint`
(`sha256(canonicalUrl)`): a duplicate feed item then collides on the document id itself, so
invariant 1 (`canonicalUrl` is unique) is enforced by the storage layer and not only by a
query that could race. Re-ingesting an existing item is a failed create, which ingestion is
expected to treat as "already collected".

Timestamps are ISO 8601 strings in the contract, and are stored as strings — not Firestore
`Timestamp`s — so a document read from Firestore is assignable to `NewsItem` without a
conversion layer (`apps/web/src/lib/admin/indexes.test.ts` and every repository test parse
documents with the shared schemas).

### Fields that may not change after creation

`id`, `fingerprint`, `canonicalUrl`, `originalUrl`, `sourceId`, `collectedAt`
(`identityUnchanged()` in `firestore.rules`). They are the dedupe identity; rewriting one
would let a duplicate slip past invariant 1. Everything else an editor owns — `title`,
`description`, `summary`, `category`, `tags`, `status`, `slug`, review fields — is mutable.

## 2. Queries and their indexes

`firestore.indexes.json` is generated from — and checked against — the query shapes in
`apps/web/src/lib/admin/queries.ts`. `apps/web/src/lib/admin/indexes.test.ts` fails when a
query the dashboard runs has no committed index; the emulator itself serves any query without
one, so this check is static on purpose.

| Query (dashboard) | Index |
|---|---|
| news filtered by `status`, newest `collectedAt` | `status ASC, collectedAt DESC` |
| + filtered by `sourceId` | `status ASC, sourceId ASC, collectedAt DESC` |
| + filtered by `category` | `status ASC, category ASC, collectedAt DESC` |
| + filtered by `sourceId` and `category` | `status ASC, sourceId ASC, category ASC, collectedAt DESC` |
| review history for one item | `newsItemId ASC, at DESC` |
| published items, feed order (ADR-002 snapshot, Phase 5) | `status ASC, publishedAt DESC` |

`status` is in every news query because the review queue is by definition filtered; an
unfiltered list of `news` is what the public is denied, so it never needs an index.
`sources` is read whole and ordered by `name` (single-field index), with the enabled filter
applied in the browser: the collection is a short editorial list, not a paginated feed.

## 3. Security rules and where each invariant lives

`firestore.rules` (deployed, tested) — the shape:

| Path | Public | Signed in, no claim | Admin |
|---|---|---|---|
| `news/{id}` read | `status == "published"` only | same as public | all |
| `news/{id}` create | — | — | `status == "pending_review"` and `id == path` |
| `news/{id}` update | — | — | yes, minus the identity fields, `slug` required when published |
| `news/{id}` delete | — | — | **never** (would orphan review history) |
| `sources/{id}` read | `enabled == true` | same as public | all |
| `sources/{id}` write | — | — | yes, `feedUrl` must be `http(s)://…` |
| `reviewEvents/{id}` read | — | — | all |
| `reviewEvents/{id}` create | — | — | own `actorUid`/`actorEmail` only |
| `reviewEvents/{id}` update, delete | — | — | **never** (append only) |
| anything else | — | — | denied |

The claim test is `request.auth.token.get('admin', false) == true`. A string `"true"`, a
`1` or a missing claim all fail it, and the emulator tests cover each.

Where the invariants from `docs/ARCHITECTURE.md` §5 are enforced:

1. *`canonicalUrl` unique* — document id is the fingerprint (ingestion), plus
   `identityUnchanged()` so a client cannot rewrite the key. Rules cannot hash, so uniqueness
   is a storage-layer property, not a rule.
2. *New items are `pending_review`* — rules reject any client create with another status. The
   Admin SDK bypasses rules, so the ingestion side is asserted by Phase 5's own tests.
3. *`published` requires `slug`* — `publishedHasSlug()` on create and update.
4. *`reviewEvents` are append-only* — there is no update or delete rule at all.
5. *Public reads are published-only* — the read rules above; a list query without a
   `status == "published"` filter is denied as a whole.

The rules are deny-by-default: a collection added later without a rule is denied to everyone,
including administrators (`match /{document=**} { allow read, write: if false; }`).

### Storage

`storage.rules` deploys one layout:

| Path | Public read | Admin write |
|---|---|---|
| `news/covers/{newsId}/{fileName}` | yes | `image/*` and ≤ 5 MB |
| everything else | no | no |

Storage rules cannot read Firestore, so "public reads only for objects referenced by
published content" (`docs/ARCHITECTURE.md` §7) is approximated by the path: only the
`news/covers/` prefix is public, and only an administrator can write there — the write happens
when the editor uploads the cover for an item they intend to publish. A stricter version
(A Function copying a cover to a public prefix on publish, and the upload prefix admin-only
read) is possible and is **not** built in Phase 4; the limitation is that the cover of an
unpublished draft is readable by anyone who knows its URL. Nothing else in the bucket is
readable at all.

Two consequences worth stating rather than discovering later:

- **A cover is associated with its item by the `coverImage` field, not by its path.**
  `NewsItem.coverImage` (optional; added to the contract on `main` `15808fe`) holds the download
  URL. The dashboard uploads to `news/covers/{newsId}/{fileName}` and then records an `edit`
  review event carrying `coverImage`, so the association lives in Firestore and the object path
  is only a naming convention. Path-derived association cannot work for the public site, which
  is why the lead added the field: the renderer cannot list the bucket, and a download URL's
  token is not something a page should reconstruct. The value is validated against the
  contract's own narrowing (a site-relative `/…` path or an http(s) URL) before it is written,
  because the rules cannot inspect a field's shape that closely. No rules change was needed —
  `coverImage` is editorial and mutable, not one of the immutable identity fields.
- **`image/*` includes `image/svg+xml`.** An administrator can upload an SVG cover. Storage
  serves it from `firebasestorage.googleapis.com`, not from the site's origin, and only an
  administrator can write one. Excluding SVG is a one-line rule change if the owner wants it.

## 4. The admin claim (ADR-004)

Being signed in with Google grants nothing. Authorization is the custom claim
`admin: true`, and only these two paths set it.

**1. The documented script** — `apps/functions/src/auth/set-admin-claim.ts`:

```bash
# Real project: credentials come from the environment, never from a committed file.
GOOGLE_APPLICATION_CREDENTIALS=/path/to/service-account.json \
  node apps/functions/src/auth/set-admin-claim.ts --email <address> --project profause-web

# Remove the claim again, and see it in the emulator:
node apps/functions/src/auth/set-admin-claim.ts --email <address> --admin=false --project profause-web
FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 \
  node apps/functions/src/auth/set-admin-claim.ts --email <address> --project demo-profause-web
```

The address is a parameter, never a constant: `profause@gmail.com` is the owner's decision
recorded in ADR-004, and this repository contains no administrator address. The script refuses
to run without `--email`, without a project, and without credentials — it never borrows the
Firebase CLI login, because that account is the administrator it is meant to authorize. It
preserves every other custom claim and reads the claim back before reporting success.

Node runs the file directly (type stripping), so no build step is needed for the script. The
module *is* in the bundle, because the recovery callable imports `mergeAdminClaim` from it, and
only that function is used there: the CLI entry point stays inert, since a CommonJS bundle turns
`import.meta` into an empty object and `invokedDirectly` is therefore false.

**2. The bootstrap allow-list, for recovery only** —
`FUNCTIONS_ADMIN_EMAILS` (comma separated, Functions env, server side, unset by default) is
read by `apps/functions/src/auth/bootstrap-admin-claim.ts`. It grants the claim to the caller
when the caller's *verified* token email is listed, only on the caller's own uid, and it
refuses everybody while the list is empty. With one administrator, a lost Google account is a
locked dashboard; this is the way back in: add the new address to the variable, redeploy, that
account claims the role once.

It **is exported now**: `src/index.ts` exports `bootstrapAdminClaim`, so the callable ships with
the next deploy. Nothing was deployed from this host — the Cloud Functions API is disabled on
`profause-web`, and a deploy is not this lane's to run. ADR-003's 2026-12-10 amendment is the
record of the decision that made this possible: a second externalised runtime dependency,
declared in `dependencies` with an exact version, listed in `scripts/build.mjs`'s `external`
array, and pinned by `src/deploy.test.ts` from both sides (an external that is not declared
fails, a declared dependency that is not external fails, and `scripts/bundle-gate.mjs` refuses to
ship a bundle that inlines `firebase-admin` or `firebase-functions`).

The handler, not only the decision function, is proven against the Functions emulator in
`apps/functions/tests/functions/callable-emulator.test.ts`: an unauthenticated caller gets
`UNAUTHENTICATED`, a caller who is not on the allow-list gets `PERMISSION_DENIED` and nothing is
written to their account, and a listed caller gets `{ admin: true }` with `admin: true` in a
*refreshed* token. That suite found a real defect before any deploy: since the v2 generation
`firebase-functions` no longer initialises the Admin SDK, so the handler's `getAuth()` threw
`app/no-app`. The fix is `src/auth/admin-app.ts`, and it is the reason the emulator run is worth
more here than the unit tests.

There is no client-writable `role`/`isAdmin` field anywhere in the model — no document holds
authorization at all. The dashboard hides controls a non-admin cannot use, and
`/admin` renders "not authorized" for a signed-in non-admin, but neither is the boundary: the
rules return no data to that account.

## 5. Local verification

```bash
# Security rules (P4-04, P4-05) — needs Java for the Firestore emulator.
firebase emulators:exec --only firestore,storage 'npm -w apps/web run test:rules'

# The same, one emulator at a time
firebase emulators:exec --only firestore 'npm -w apps/web run test:rules'

# The admin claim path against the Auth emulator (no credentials, no real project).
firebase emulators:exec --only auth --project demo-profause-web 'npm -w apps/functions run test:auth'

# The recovery callable through the Functions emulator: the handler, over HTTP, with minted
# tokens. FUNCTIONS_ADMIN_EMAILS is the runtime's allow-list; the test reads the same variable
# to know which caller is supposed to be refused.
FUNCTIONS_ADMIN_EMAILS=recovery@example.test \
  firebase emulators:exec --only auth,functions --project demo-profause-web \
  'npm -w apps/functions run test:functions'
```

The Functions emulator has a version floor: `firebase-tools` 14.12.0 (the global CLI on this
host on 2026-12-10) cannot serve a `firebase-functions` v7 codebase — it fails with
`functions.config() has been removed in firebase-functions v7` and then
`Failed to load function` on the first request. The recorded run used
`npx firebase-tools@15.39.0`, and the Firestore, Storage and Auth emulators work on either
version. Pinning `firebase-tools` in the repository is a decision for the lead, not something
this lane added.

The tests use a `demo-` project id, so nothing in them can address the real project. They are
deliberately outside `npm test`: `npm run verify` must stay runnable without an emulator, and
a rule test that silently skips when no emulator is up proves nothing.

**After any change to a lockfile, run `npm install` in each worktree before trusting a green
`verify` (F16).** A worktree whose `node_modules` predates a new devDependency reports
`ts(2307) Cannot find module` from `astro check` — which type-checks `apps/web/tests/**`, not
only `src/**` — with a correct lockfile and correct code. On 2026-12-10 that is exactly how
merging P4-02/P4-04 into `main` went red until `npm install` was run there.

## 6. What Phase 4 does not cover

- Enabling the Google sign-in provider and authorizing `profause.online` are console actions on
  project `profause-web` that the CLI on this host cannot perform. Until they are done, no
  real sign-in can be exercised; every claim and denial path is instead proven with tokens
  minted in the emulator.
- `firebase.json` emulator ports, hosting and the deploy path belong to L1/L6.
- The nightly news snapshot and publish dispatch (ADR-002) are Phase 5.
