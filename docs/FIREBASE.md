# Firebase: data model, security rules and editorial access

Status: Phase 4R (2026-12-10). Owner of this document: lane L4 (Firebase).

**ADR-006 (no authentication) is in force.** There is no Firebase Auth, no `admin` claim, no
deployed dashboard and no browser Firebase SDK in `apps/web`: Phase 4's authentication was
deleted, not disabled. What is left is a data model, rules that deny every client write, and
writes that arrive only through the Admin SDK — the news pipeline (Phase 5) and the local
editorial CLI (`tools/editorial`, P4R-03). §4 records what the claim path was and why nothing
replaces it; P4R-04 deleted its last code.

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
Admin SDK makes. `tools/editorial`'s `edit` command takes exactly four keys — `summary`,
`tags`, `category`, `coverImage` — as a typed object (P4R-03), so no command can even *name* an
identity field; that is a structural guarantee rather than an assertion over a write it would
have to guess at.

## 2. Queries and their indexes

`firestore.indexes.json` declares six composites. Three are the ones the editorial tool issues and
three are not issued by any command yet; the Admin SDK requires them either way, because an index
is a property of the query, not of the credential.

| Query (`tools/editorial`) | Index |
|---|---|
| `list --status`, newest `publishedAt` first (`list` without the flag runs this once per status) | `status ASC, publishedAt DESC` |
| `show <id>`'s review history, which asks `at` descending and reverses | `newsItemId ASC, at DESC` |
| `sources list`, ordered by `name` | single-field, automatic — no declaration |

Those are the three tuples the tool exists to issue, and they are the three
`tools/editorial/tests/emulator/index-coverage.ts` checks: each row is derived from the same
exported `QueryShape` the query is built from, so a query that changes cannot leave a hand-retyped
tuple behind, and the emulator half prints each `list --status` count with a total-of-four guard so
"no rows" cannot pass as "index served".

Three of the six declarations in `firestore.indexes.json` are issued by **no command today** —
`status + sourceId + collectedAt`, `status + category + collectedAt`, and the pair — because
`list` takes only `--status`; they are what the dashboard offered and what a filtered list or
Phase 5's ingestion would need. They stay, and they are **unwatched**: a static index check can
only cover a query that exists, so an index nobody issues is one nothing tests. Deleting them, or
giving them a caller, is a Phase 5 decision recorded as **F64** rather than a thing to settle here.

`status` is in every news query because an editorial list is by definition filtered; an
unfiltered list of `news` is what the public is denied, and no client query needs an index for
it. `sources` is read whole and ordered by `name` (single-field index).

Phase 4 kept a static check, in the dashboard's test tree, that failed when a query the
dashboard ran had no committed index — the emulator serves any query without one, so a green
emulator run says nothing about production. That check was deleted with the dashboard. P4R-03
reinstated it for the queries the CLI actually issues, which is the whole of what such a check can
cover; the three unissued declarations above are outside it by construction, and F64 is the row
that says so rather than a silence.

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
- **`image/*` includes `image/svg+xml`, so the CLI identifies a cover by its bytes.** It accepts
  png, jpeg, gif, webp and avif and **refuses SVG** with `not an image this CLI accepts`; a file
  named `.png` that is really HTML is refused the same way. The reason is that an SVG served
  from `firebasestorage.googleapis.com` is an XML document with script and `foreignObject`
  content, i.e. an XSS payload on a URL the site publishes, and no rule this project has would
  inspect it — so the check belongs where the bytes are already in hand. The size bound (5 MB) is
  applied before the write and leaves no object, no `coverImage` and no event behind on refusal.

## 4. Editorial access, and the authorization that is gone

Phase 4 gave the dashboard its authorization through a custom claim, `admin: true`, set by two
paths and read by rules and Functions. **P4R-04 deleted all of it** (ADR-006): the claim-setting
script `apps/functions/src/auth/set-admin-claim.ts`, the bootstrap recovery callable
`apps/functions/src/auth/bootstrap-admin-claim.ts`, the `FUNCTIONS_ADMIN_EMAILS` allow-list, the
`admin` custom claim, the Auth emulator suites and the dashboard that consumed them. Nothing
replaces the claim, because there is no client left to authorize: every write in this system
comes from the Admin SDK, which bypasses the rules, and every read is either public
(published-only) or nobody's.

The editorial access path is `tools/editorial` on the owner's machine (P4R-03) — a credential on
one machine, not an identity system. It records `EDITORIAL_OPERATOR` (`name <email>`) on each
`ReviewEvent` as `actorUid`/`actorEmail` and sets `via` to `"editorial-cli"`; those values are
**self-asserted**, nothing verifies them, and no behaviour may treat them as an identity
(`AGENTS.md`, `docs/ARCHITECTURE.md` §4). The Console remains a documented fallback for recovery,
and it bypasses both validation and `reviewEvents` — which is why it is a fallback and not the
workflow.

### The CLI's commands, and the two initialisers

Run it from the repository root: `npm run editorial -- <command> [options]`. **The double dash is
load-bearing**, not style: without it npm reads a flag such as `--status` itself and passes the
rest as positionals, so the CLI exits 1 with `error: expected no arguments`. `npm run editorial --
--help` prints the canonical list, and it is canonical because it is the CLI's own text:

```
list [--status <status>]        news items, newest published first; all statuses when omitted
show <id>                       one item and its review events, as JSON
approve <id>                    pending_review → approved
reject <id> --note <text>       pending_review or approved → rejected, recording the note
publish <id> --slug <slug>      approved → published; sets slug and publishedAt
unpublish <id>                  published → approved
edit <id> [--summary <text>] [--tags a,b] [--category <category>] [--cover-image <ref>]
cover <id> <file>               upload png/jpeg/gif/webp/avif (max 5 MB) and record its URL
sources list | enable <id> | disable <id> | add --name <name> --feed-url <url> --category <c>
```

The workspace's `preeditorial` script builds `packages/shared` and then the CLI, so a clean clone
runs the root command with nothing built by hand. Its target is either both emulator hosts with a
`demo-` project or `FIREBASE_SERVICE_ACCOUNT_JSON`; `tools/editorial/src/env.ts` refuses a
half-set pair, a real credential beside the emulators, and any host that is not loopback, so a
mistake in the environment cannot quietly reach the real project.

There are two Admin SDK initialisers and they are deliberately not one:
`apps/functions/src/admin/app.ts` for Functions, `tools/editorial/src/admin.ts` for the CLI. A
Functions instance may be *handed* an app by the runtime (`getApps()[0] ?? initializeApp()`),
while the CLI owns exactly one and treats a second initialisation as a bug. Neither has a caller
in the deployed bundle today — P4R-04 deleted the recovery callable that was `firebase-admin`'s
only importer — so `apps/functions/scripts/bundle-gate.mjs` checks that `firebase-admin` is
*declared and externalised* rather than that `lib/index.js` requires it; Phase 5's ingestion
imports the SDK and restores the artifact half of that check.

## 5. Local verification

```bash
# Security rules (P4R-02) — needs Java for the Firestore emulator, no credentials, no project.
npx firebase emulators:exec --only firestore,storage --project demo-profause-web \
  'npm -w apps/functions run test:rules'

# The same, one emulator at a time
npx firebase emulators:exec --only firestore --project demo-profause-web \
  'npm -w apps/functions run test:rules'
```

The suites live in `apps/functions/tests/rules/**` with `vitest.rules.config.ts`, not in
`apps/web`: ADR-006 removed the browser Firebase SDK from that workspace, and rules tests drive
Firestore through the JS client. They use a `demo-` project id, so nothing in them can address
the real project.

```bash
# The deployed bundle, served by the Functions emulator: build first, then start it.
npm -w apps/functions run test:emulators

# The same, by hand. Build FIRST: a Functions instance loads its bundle at its first
# invocation, so a build inside emulators:exec leaves it serving the stale bundle (F17).
npm -w apps/functions run build
npx firebase emulators:exec --only functions --project demo-profause-web \
  'npm -w apps/functions run test:functions'
```

```bash
# The editorial CLI's suite (P4R-03): the two emulators again, plus the operator who is
# recorded on every event the suite writes.
EDITORIAL_OPERATOR='Your Name <you@example.com>' \
  npx firebase emulators:exec --only firestore,storage --project demo-profause-web \
  'npm -w tools/editorial run test:emulator'
```

That suite refuses rather than skips. `tests/emulator/global-setup.ts` runs `guard.ts` before
collection and prints its subject (both hosts, the project, "no service account", the operator);
with either host unset, a credential present, or a host that is not loopback, it exits 1 with
**zero tests** — a documented rule cannot do that, and a suite that quietly skipped would report
the same green as one that ran. The repository's `firebase.json` uses ports 8080/9199, which are
host-wide: when another lane holds them, a temporary `--config` on other ports is the fix, and it
needs **absolute** paths for `firestore.rules` and `storage.rules`, because a relative path in a
temp config resolves from the config's own directory and fails with
`Error: File not found`.

The served bundle identifies itself. `scripts/build.mjs` hashes `src/**` and
`apps/functions/package.json` into a build id, writes it into `lib/index.js` and
`lib/build-id.json`, and `health` answers with the id the instance was **loaded** with.
`tests/functions/build-id-emulator.test.ts` compares that with the id on disk, so a run whose
emulator started before the last build fails naming both ids and says the bundle is stale —
rather than passing against code nobody is serving.

The CLI is pinned, not inherited from `PATH`. `firebase-tools` `15.39.0` is an exact root
`devDependency`, so `npx firebase …` runs the version this repository was tested with
(`npx firebase --version` prints it). The global 14.12.0 on this host on 2026-12-10 cannot serve
a `firebase-functions` v7 codebase: it fails with
`functions.config() has been removed in firebase-functions v7` and then `Failed to load function`
on the first request. The npm scripts call `npx --no-install firebase …`, so a missing pin is an
error instead of a silent download or a fallback to whatever is installed globally. No
`.firebaserc` is needed — it is gitignored, so a clean clone has none — which is why every
command here passes `--project` explicitly.

Every suite uses a `demo-` project id, so nothing in them can address the real project. They are
deliberately outside `npm test`: `npm run verify` must stay runnable without an emulator, and a
test that silently skips when no emulator is up proves nothing.

**After any change to a lockfile, run `npm install` in each worktree before trusting a green
`verify` (F16).** A worktree whose `node_modules` predates a new devDependency reports
`ts(2307) Cannot find module` from `astro check` — which type-checks `apps/web/tests/**`, not
only `src/**` — with a correct lockfile and correct code. On 2026-12-10 that is exactly how
merging P4-02/P4-04 into `main` went red until `npm install` was run there.

## 6. What Phase 4 does not cover

- There is no sign-in to enable and no provider to configure any more: ADR-006 removed the
  Google provider, the authorized domains and the claim from the design, so the console steps
  Phase 4 documented are moot rather than pending.
- `firebase.json` emulator ports, hosting and the deploy path belong to L1/L6.
- The nightly news snapshot and publish dispatch (ADR-002) are Phase 5.
- `tools/editorial` (P4R-03) is the replacement for the dashboard: §4 carries its commands and
  §5 its emulator run. It is a local tool, never uploaded by `firebase deploy`.
- Nothing was deployed from this host: the Cloud Functions API is disabled on `profause-web`,
  and a deploy is not this lane's to run.
