# Firebase: data model, security rules and editorial access

Status: Phase 4R (2026-12-10). Owner of this document: lane L4 (Firebase).

**ADR-006 (no authentication) is in force.** There is no Firebase Auth, no `admin` claim, no
deployed dashboard and no browser Firebase SDK in `apps/web`: Phase 4's authentication was
deleted, not disabled. What is left is a data model, rules that deny every client write, and
writes that arrive only through the Admin SDK — the news pipeline (Phase 5) and the local
editorial CLI (`tools/editorial`, P4R-03). §4 records what the claim path was and why nothing
replaces it; P4R-04 deletes its last code.

It documents what this repository deploys: `firestore.rules`, `firestore.indexes.json`,
`storage.rules`, the editorial access path and the emulator commands. Contracts live in
`docs/ARCHITECTURE.md` §5; this file does not restate them, it says how they are stored and
enforced.

## 1. Collections

Firestore is the source of truth for collected news and review records only
(`docs/ARCHITECTURE.md` §4). Articles and projects stay in MDX.

| Path | Document id | Written by | Read by |
|---|---|---|---|
| `news/{newsId}` | `NewsItem.id` | Phase 5 ingestion (Admin SDK), `tools/editorial` | public (published only), `tools/editorial`, the Console |
| `sources/{sourceId}` | `NewsSource.id` (a slug such as `src-astro`) | `tools/editorial`, the Console | public (enabled only), `tools/editorial`, the Console |
| `reviewEvents/{eventId}` | `ReviewEvent.id` | `tools/editorial` (append only) | `tools/editorial`, the Console |

Nothing reads these collections in a browser any more, so the rules below describe a single
client capability: public read of published news and enabled sources.

**Document id equals the contract's `id` field.** No rule enforces that now — with no client
writes there is no write for a rule to inspect — so it is a writer invariant: `tools/editorial`
validates every document against `packages/shared` before it writes it (P4R-03). Phase 5
creates a `news` document with `newsId = fingerprint` (`sha256(canonicalUrl)`): a duplicate
feed item then collides on the document id itself, so invariant 1 (`canonicalUrl` is unique)
is enforced by the storage layer and not only by a query that could race. Re-ingesting an
existing item is a failed create, which ingestion is expected to treat as "already collected".

Timestamps are ISO 8601 strings in the contract, and are stored as strings — not Firestore
`Timestamp`s — so a document read from Firestore is assignable to `NewsItem` without a
conversion layer.

### Fields that may not change after creation

`id`, `fingerprint`, `canonicalUrl`, `originalUrl`, `sourceId`, `collectedAt`. They are the
dedupe identity; rewriting one would let a duplicate slip past invariant 1. Everything else an
editor owns — `title`, `description`, `summary`, `category`, `tags`, `status`, `slug`,
`coverImage`, review fields — is mutable. This used to be `identityUnchanged()` in
`firestore.rules`; it moved to the writer with ADR-006, because a rule cannot see a write the
Admin SDK makes. `tools/editorial` has no command that rewrites an identity field, and P4R-03
asserts that.

## 2. Queries and their indexes

`firestore.indexes.json` holds the composite indexes the editorial tool's queries need. The
Admin SDK still requires them: an index is a property of the query, not of the credential.

| Query (`tools/editorial`) | Index |
|---|---|
| `list --status`, newest `collectedAt` | `status ASC, collectedAt DESC` |
| + filtered by `sourceId` | `status ASC, sourceId ASC, collectedAt DESC` |
| + filtered by `category` | `status ASC, category ASC, collectedAt DESC` |
| + filtered by `sourceId` and `category` | `status ASC, sourceId ASC, category ASC, collectedAt DESC` |
| review history for one item | `newsItemId ASC, at DESC` |
| published items, feed order (ADR-002 snapshot, Phase 5) | `status ASC, publishedAt DESC` |

`status` is in every news query because an editorial list is by definition filtered; an
unfiltered list of `news` is what the public is denied, and no client query needs an index for
it. `sources` is read whole and ordered by `name` (single-field index).

Phase 4 kept a static check (`apps/web/src/lib/admin/indexes.test.ts`) that failed when a
query the dashboard ran had no committed index — the emulator serves any query without one, so
a green emulator run says nothing about production. That check was deleted with the dashboard;
P4R-03 reinstates it beside the CLI's query shapes rather than leaving the indexes unwatched.

## 3. Security rules

`firestore.rules` (deployed, tested) — the whole matrix, because with ADR-006 there are only
two actors left:

| Path | Public read | Any client write |
|---|---|---|
| `news/{id}` | `status == "published"` only | **never** |
| `sources/{id}` | `enabled == true` | **never** |
| `reviewEvents/{id}` | **never** | **never** |
| anything else | **never** | **never** |

`request.auth` appears nowhere in the file: there is nothing to authenticate as, so there is
no claim, session or role to check, and the rules tests prove denial without minting a token
(at most, one block mints a token to show that it changes nothing). Every write rule is
`if false`, including `delete` — nothing can be deleted by a client, which is what keeps
review history (invariant 4) append-only from the only direction a rule can still speak about.

Where the invariants from `docs/ARCHITECTURE.md` §5 are enforced:

1. *`canonicalUrl` unique* — document id is the fingerprint (ingestion) plus a writer that
   cannot rewrite the key. Rules cannot hash, and no longer see writes.
2. *New items are `pending_review`* — the ingestion path and the CLI's create transition. The
   Admin SDK bypasses rules, so this is asserted by their own tests (Phase 5, P4R-03).
3. *`published` requires `slug`* — the CLI's publish transition, and the shared schema. A rule
   cannot inspect a write it never sees.
4. *`reviewEvents` are append-only* — the collection is unreadable and unwritable to clients,
   and the CLI exposes no update or delete command.
5. *Public reads are published-only* — the read rules above; a list query without a
   `status == "published"` filter is denied as a whole.

The rules are deny-by-default: a collection added later without a rule is denied to everyone
(`match /{document=**} { allow read, write: if false; }`).

### Storage

`storage.rules` deploys one layout:

| Path | Public read | Any client write |
|---|---|---|
| `news/covers/{newsId}/{fileName}` | yes | **never** |
| everything else | no | no |

The content-type and 5 MB limits Phase 4 asserted in the rules now belong to the writer:
`tools/editorial cover` refuses a non-image and anything over 5 MB before it uploads (P4R-03),
and the Admin SDK bypasses rules. A rule cannot bound a write it never receives; what the
rules still guarantee is that nobody else can put an object in the bucket.

Storage rules cannot read Firestore, so "public reads only for objects referenced by published
content" (`docs/ARCHITECTURE.md` §7) is approximated by the path: only the `news/covers/`
prefix is public. **Known limitation, unchanged:** the cover of an unpublished draft is
readable by anyone who knows its URL. A stricter version (a Function copying a cover to a
public prefix on publish, and the upload prefix unreadable) is possible and is **not** built.

Two consequences worth stating rather than discovering later:

- **A cover is associated with its item by the `coverImage` field, not by its path.**
  `NewsItem.coverImage` holds the download URL. The CLI uploads to
  `news/covers/{newsId}/{fileName}` and then records an `edit` review event carrying
  `coverImage`, so the association lives in Firestore and the object path is only a naming
  convention. Path-derived association cannot work for the public site: the renderer cannot
  list the bucket, and a download URL's token is not something a page should reconstruct.
- **`image/*` includes `image/svg+xml`.** An SVG cover can be uploaded by the CLI. Storage
  serves it from `firebasestorage.googleapis.com`, not from the site's origin. Excluding SVG is
  a one-line CLI check if the owner wants it.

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
# Security rules (P4R-02) — needs Java for the Firestore emulator, no credentials, no project.
firebase emulators:exec --only firestore,storage --project demo-profause-web \
  'npm -w apps/functions run test:rules'

# The same, one emulator at a time
firebase emulators:exec --only firestore --project demo-profause-web \
  'npm -w apps/functions run test:rules'
```

The suites live in `apps/functions/tests/rules/**` with `vitest.rules.config.ts`, not in
`apps/web`: ADR-006 removed the browser Firebase SDK from that workspace, and rules tests drive
Firestore through the JS client. They use a `demo-` project id, so nothing in them can address
the real project.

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
