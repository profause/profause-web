# profause-web — Implementation Backlog

Status: v1, 2026-12-10. Owner: profause. Maintained by the lead (Me).
Every task below is independently verifiable. A task is **Done** only when its acceptance criteria have been run and the output pasted in the task thread, and an independent reviewer has accepted it. Self-reported success without command output is a defect, not a report.

## 1. Lane map

| Lane | Role | Agent | Channel |
|---|---|---|---|
| L0 | Lead: architecture, contracts, integration, merge approval | Me | profause-squad |
| L1 | Foundation: Astro/TS/Tailwind/monorepo/shared package | SWE | profause-squad |
| L2 | Frontend: pages, layouts, components, themes, SEO | Frontend (created 2026-12-10) | profause-squad |
| L3 | Content: MDX, content collections, Keystatic | Content (created 2026-12-10) | profause-squad |
| L4 | Firebase: Auth, Firestore, Storage, rules, admin dashboard | Firebase (created 2026-12-10) | profause-squad |
| L5 | News: RSS ingestion, dedupe, classification, editorial actions | lane agent, created at Phase 5 unblock (needs L4 contracts) | profause-squad |
| L6 | CI/CD, deploy, release validation | SWE + Code-reviewer, supervised by Me | profause-squad |

Review is never done by the author of the change. Code-reviewer reviews lane work; for Code-reviewer's own output, Me reviews.

Staffing, decided by the owner 2026-12-10: each unblocked lane gets a dedicated agent rather than sharing SWE. Frontend owns L2, Content owns L3, Firebase owns L4, SWE keeps L1 and L6; the L5 agent is created when Phase 5 unblocks (it needs L4's contracts).

## 2. Phase 0 — done by the lead (this session)

| ID | Deliverable | State |
|---|---|---|
| P0-01 | Repository inspection: dir held only `PLAN.md`, no git history, no code | done |
| P0-02 | `docs/ARCHITECTURE.md`: boundaries, shared contracts, env contract, security invariants, ADR-001…004 | done |
| P0-03 | `AGENTS.md`: the rules every agent in this repo follows | done |
| P0-04 | This backlog, with dependencies and acceptance criteria | done |
| P0-05 | `git init` + first commit on `main` (PLAN.md + docs) so worktrees can exist | done |

## 3. Phase 1 — Foundation (owner: SWE, branch `feat/phase1-foundation`)

Gate to Phase 2: all nine tasks accepted and `npm run verify` green on the branch, then merged by Me into `main`.

Audit (2026-12-10): all nine tasks accepted by independent review; six findings fixed on the branch before merge — F1 `build.format: 'directory'` so `Astro.url` is the served URL (ADR-005), F2 `http(s)`-only URL fields, F3 deploy-test externals assertion that cannot fail open, F4 `.gitignore` for `.firebaserc`/service-account files, F5 README wording about inlining, F6 `keyof` parity between the parsed and published shapes. Deferred to their phases: `site` + canonicals (P2-08), render-time href hardening (P2-07), news invariants (P5-03/P5-06). The `firebase functions:list` half of P1-07 was justification-accepted then — no authenticated project existed yet; it was closed against the real project on 2026-12-10 (see *P1-07 residual* below). Follow-up from reviewing the tooling commits: F7 reaches `.astro` frontmatter with the core ESLint rules and scopes the plugin's `astro/*` rules to `.astro` files. Known, not a defect: `@astrojs/compiler-rs` is in the tree at two versions (`0.6.0` under `astro`, `0.5.3` nested under the Astro lint/format plugins) — not dedupable while the ranges disagree, worth a glance at Phase 6 deploy time.

**Merged** into `main` @ `4e644f5` (2026-12-10), branch `feat/phase1-foundation` @ `4d6e8de`. Eleven more fixes landed after the first report, all of the same shape — a rule that answered "nothing wrong" when it could not see the thing it was checking. F8 pins the esbuild externals from both sides (`externals` must equal `runtimeDeps` ∪ `RUNTIME_PROVIDED`); F9 applies the registry-range rule to every dependency field, closing a `file:` specifier in `devDependencies`; F10 makes the failure message state the pinning policy rather than mislabelling valid npm syntax; F11 and F12 read the externals through comments instead of off them (line, inline-block and multi-line-block shapes all fail a comment-substituted array). One boundary remains and is documented in the test: a *string literal* containing `external: [...]` would still be read as config. Post-merge gate on `main`: `npm ci` 4.7 s, `npm run verify` 9.2 s, exit 0, 35 + 15 + 22.

The lesson worth keeping: every one of F1–F12 looked green before it was probed, and a green run on an unparsed file, an unmatched regex or a stale `dist` is indistinguishable from a correct one. Each fix therefore shipped with the negative control that turns its silence into a failure.

**P1-07 residual — local Firebase wiring, accepted 2026-12-10** (SWE, `swe/firebase-local-wiring`, worktree off `main` `e30911c`, **zero commits** — the deliverable is gitignored config, so there is no diff and no PR). Evidenced: `.firebaserc` = `{"projects":{"default":"profause-web"}}`, ignored by `.gitignore:15`; `git status --porcelain` empty throughout. `firebase functions:list --project profause-web` now **authenticates and resolves the project** and fails for a real reason — exit 1, 403 `SERVICE_DISABLED` for `cloudfunctions.googleapis.com` — with `--debug` showing credentials and project resolution succeeding before the API call, and two positive controls on the same project (`projects:list`, `apps:list`, both exit 0) separating "auth broken" from "API off". `apps:sdkconfig web 1:529026543852:web:6064622efd0a3430f935c9`

**P1-07 closed 2026-12-10 — the owner-side half, verified by the lead.** profause enabled the Cloud Functions API and confirmed Blaze. The 403 is gone, and it was measured rather than assumed: `firebase functions:list --project profause-web --debug` now logs `<<< [apiv2][status] GET https://cloudfunctions.googleapis.com/v1/projects/profause-web/locations/-/functions 200` with body `{}`, then the same for `/v2/…/functions?filter=environment%3D%22GEN_2%22`, 200 with `{}` — the authenticated call reaches the API and the project holds **0 functions**. It is the same call that returned 403 `SERVICE_DISABLED` earlier today, so both directions of one probe exist rather than one green and no negative. P1-07's acceptance line ("listed by `firebase functions:list --project <project>`") is met: listed, empty. **Two caveats worth keeping:**
- This firebase-tools version **exits 0 even when the call fails** — `--project profause-web-nope-zzz` prints `Error: Failed to list functions for …` and still exits 0. So the exit code alone is not evidence here; the `apiv2` status line in `--debug` is. A future reader with `exit 0` in hand has proved nothing.
- **Blaze is recorded on the owner's word, not verified.** It is not readable from this CLI without performing a deploy, and a deploy is P6-03's job. The first `functions deploy` proves or disproves it; nothing before then depends on it, since emulators neither bill nor need it. exited 0 and was mapped 1:1 onto the six keys `apps/web/src/lib/env.ts` requires, into ignored `apps/web/.env`; no value was reproduced in the report.

Env dependency, measured rather than assumed: `npm run verify` **exits 1 without `apps/web/.env`** and 0 with it. `format:check` and `lint` pass either way; `astro check` cannot load the config, because `apps/web/astro.config.mjs` calls `parsePublicEnv` at config-load time (P1-04's fail-fast). **Placeholder values are sufficient** — a third run with `.env.example` copied verbatim passed 35/15/22, since the schema enforces `min(1)` and nothing validates a key over the network. Lead re-ran `npm run verify` independently in the branch worktree: exit 0, tree clean. *Consequence for every lane: a worktree off `main` shows red `check` until `cp .env.example apps/web/.env`; that red says nothing about the lane's own code.* README lines 30/62 already state the step, so no check was added — a test asserting it would only restate a failure the config-load path already raises by key name.

Findings from this task:

- **F13 (closed 2026-12-10, SWE, merged `1e46537`):** both tracked templates named `profause-web-dev`, which **does not exist** among the account's 19 projects — exactly the placeholder that made the old `functions:list` half unprovable, and a trap for any lane that copies it under a *green* `verify`. Now `.firebaserc.example` defaults to `profause-web`, and `.env.example` names the real auth domain, project id and storage bucket (`profause-web.firebasestorage.app`, 32 chars, copied out of the sdkconfig-derived config rather than derived from the project id); the API key, sender id and app id stay `replace-me`, and the header line — which had become false the moment two values turned real — now reads "placeholders or the project's public identifiers — never credentials". Lead re-ran both directions in the branch worktree with `apps/web/.env` the only source (`env | grep -c '^PUBLIC_FIREBASE_'` = 0): `cp .env.example apps/web/.env && npm run verify` → exit 0 (35/15/22, 0 check errors); the same file with the six `PUBLIC_FIREBASE_*` lines stripped → exit 1, dying in `check` at `parsePublicEnv` (`env.ts:37:9`, called from `astro.config.mjs:22:41`), which is the stage that owns an invalid public env. Post-merge gate on `main` @ `1e46537`: `npm run verify` exit 0, clean tree, 35/15/22. The main worktree's gitignored `apps/web/.env` was still a copy of the old template (dead project ids, placeholder keys); the lead replaced it with the sdkconfig-derived config so the checkout under `main` is wired to a project that exists.
- **F14 (closed 2026-12-10, SWE, merged `04fd9db`):** `README.md:105` and `:107` passed `--project profause-web-dev` in the emulator commands, the same dead name F13 removed from the templates, and the prose above them called `.firebaserc.example` a "development project placeholder" to be replaced with "your own project id". Not fail-open, and measured rather than assumed: `firebase emulators:exec --only firestore --project profause-web-dev 'echo booted-dev'` exits 0 — the emulator simulates a project id that resolves nowhere — so nothing went red; it only taught a name that does not exist. Now both commands name `profause-web`, the prose matches the templates, `.env.example` is described by reference to §6 rather than restated, and README states the measured fact so the next stale name is recognisable as harmless-but-wrong instead of being trusted. Lead re-ran: `grep -n 'profause-web-dev' README.md` exit 1, `git diff --stat de8de49..HEAD` README only (12+/5−). Post-merge gate on `main` @ `04fd9db`: `npm run verify` exit 0, clean tree.
- **Hygiene, 2026-12-10:** SWE could not verify the Hosting half of F14's claim because PID 54558 — `firebase emulators:start --only hosting --project demo-profause`, cwd `~/.buzz/WORKTREES/profause-web.phase2`, orphaned (ppid 1) since 15:06 — held 4400/4500/5050 for 14 minutes after the session that started it moved on. The lead killed it and the ports are free. Rule for every lane: use `firebase emulators:exec … '<script>'`, which shuts down after the script, and never leave `emulators:start` running past the check that needed it — a listening port outlives the shell, and the next lane reads the collision as a defect in its own code.
- **F16 (open, Firebase, with P4-01's report):** merging `d21590d` into `main` sent `npm run verify` **red** — 3 × `ts(2307) Cannot find module '@firebase/rules-unit-testing'` — while `package-lock.json` already carried it, because `node_modules` on `main` predated the new devDep and `astro check` type-checks `apps/web/tests/**`, not only `src/**`. `npm install` on `main` fixed it (exit 0, 17 check files, 0 errors; 35 + 22 + 22 tests). The lockfile was right and the code was right; the tree was stale, and a red gate that means "install state" costs the next reader a real investigation. Document the one-line rule where the emulator commands live (`docs/FIREBASE.md`): after any lockfile change, `npm install` in every affected worktree before trusting `verify`.
- **F15 (open, SWE, cosmetic — fold into the next README touch, no lane of its own):** `README.md:30` comments the copy as `# local placeholder environment, never committed`, which understates the file now that the project id, auth domain and bucket are real. `# local dev environment` is the candidate. Not worth a branch on its own.
- **Owner step (§9 item 1) — closed 2026-12-10.** The Cloud Functions API is enabled on `profause-web`; `functions:list` returns 200 with an empty list, so P1-07 is closed on both halves (see the closing paragraph above for the evidence and the two caveats). Blaze is on the owner's word and stays unproven until P6-03 deploys.
- **Deferred to L6/Phase 6:** the six `PUBLIC_FIREBASE_*` values must exist as workflow env before CI can run `verify` at all — placeholders suffice. Nothing to pin yet: `.github/workflows` does not exist. Meanwhile the local suite the later lanes need works: `firebase emulators:exec --only auth,firestore --project profause-web '<script>'` boots both emulators, exits 0, and leaves `git status` empty.

**P1-01 Monorepo scaffold**
Create npm workspaces `apps/*`, `packages/*`; `apps/web`, `apps/functions`, `packages/shared`; root `tsconfig.base.json` (strict), `.gitignore` (node_modules, dist, .env*, .astro, .cache, lib, coverage), `.nvmrc`, `engines`, root scripts that fan out to workspaces.
*AC:* `npm ci` from a clean clone exits 0; `npm ls -ws --depth 0` lists the three workspaces; no `.env` or secret file is tracked (`git ls-files | grep '\.env'` shows only `.env.example`).

**P1-02 Astro + TypeScript + Tailwind**
Astro app in `apps/web` with `output: 'static'`, strict TS inheritance, Tailwind via its first-party Vite plugin, one placeholder page, a base layout.
*AC:* `npm -w apps/web run build` exits 0 and emits `dist/index.html`; `npx astro check` reports 0 errors; built CSS contains a compiled Tailwind utility (grep the emitted asset); no `any` in `src/`.

**P1-03 Tooling and one verification command**
Prettier, ESLint (flat config, typescript-eslint), `astro check`, Vitest for `apps/web` and `packages/shared`; root `npm run verify` = format:check + lint + check + test + build.
*AC:* `npm run verify` exits 0 on a clean tree; introducing a type error makes `check` fail and a lint error makes `lint` fail — paste both failures and the restored green run.

**P1-04 Environment validation**
`apps/web/src/lib/env.ts` and `apps/functions/src/env.ts` validate their variables with zod and fail fast naming the missing key. `.env.example` documents every key. A test asserts the schema and `.env.example` agree.
*AC:* build with a missing public var fails with the variable name in the message; `npm test` includes the schema-vs-example test; `.env.example` has no real values.

**P1-05 Firebase browser SDK init**
`apps/web/src/lib/firebase/client.ts`: lazy singleton over validated env; no Admin SDK, no hardcoded config, no top-level side effects that break static build.
*AC:* `grep -rn 'firebase-admin' apps/web` returns nothing; `npm -w apps/web run build` passes with env present and fails with a named missing var; a Vitest test asserts the singleton is created once.

**P1-06 `packages/shared` contracts**
Implement the types and zod schemas from `docs/ARCHITECTURE.md` §5 (NewsItem, NewsSource, ReviewEvent, NewsStatus, NewsCategory, AdminClaims), build to `dist/` with declarations and an `exports` map, plus schema tests.
*AC:* `npm -w packages/shared run build` emits `.d.ts`; tests reject a bad `status`, a missing `canonicalUrl`, a `published` item without `slug`, and accept a valid pending item (≥8 cases); both apps import from the package, not from a copy.

**P1-07 Cloud Functions skeleton**
`apps/functions` with `firebase-functions` v2, a `health` HTTPS function, shared logging helper, esbuild bundle to `lib/index.js`, eslint + one unit test.
*AC:* `npm -w apps/functions run build` emits `lib/index.js`; `npm -w apps/functions test` passes; the bundle contains no service-account material (`grep -ri 'private_key' apps/functions/lib` empty); the function is exported from `src/index.ts` and listed by `firebase functions:list --project <emulator/placeholder>` or justified if that needs a real project.

**P1-08 Firebase project configuration files**
`firebase.json` (hosting target `apps/web/dist`, functions source, emulators for auth/firestore/functions/storage), `firestore.indexes.json` (empty but valid), placeholder rules files that deny by default, `.firebaserc.example` with `profause-web-dev` — superseded by F13, which names `profause-web`, the only project that exists.
*AC:* `firebase.json` parses (`node -e "JSON.parse(...)"`); `firebase emulators:start --only firestore` boots and denies an unauthenticated write; no real project id or credential is committed.

**P1-09 README and local workflow**
README: what the project is, prerequisites (Node version), install, `npm run dev`, `npm run verify`, env setup, directory map, link to `docs/`. Include the "how to add an article" placeholder to be filled by L3.
*AC:* the author follows the README from a fresh clone in a scratch directory and reports the exact commands and output; first-run time recorded.

## 4. Phase 2 — Public website (owner: L2, branch `feat/phase2-public-site`)

Depends on: P1 gate. Must not edit `src/content/**`, `src/lib/content/**`, `keystatic.config.ts`, `apps/functions/**`, `packages/shared/**`, or `firestore.rules`.

- **P2-01** Design tokens + light/dark theme with persisted choice and no flash of wrong theme. *AC:* toggle persists across reloads and routes; `prefers-color-scheme` respected on first visit; axe run reports no color-contrast violations in both themes.
- **P2-02** Responsive shell: header/nav/footer/skip-link, mobile menu keyboard accessible. *AC:* no horizontal scroll at 320/375/768/1280 px (screenshots or a Playwright check at those widths); tab order reaches all nav items; every nav link returns 200.
- **P2-03** Home page (intro, featured projects, latest articles, latest news). *AC:* renders with real content collections and gracefully with empty collections; Lighthouse performance ≥ 90 on the built output.
- **P2-04** About page from structured content, not hardcoded prose in the component.
- **P2-05** Projects index + detail, plus the site-wide 404 page (`src/pages/404.astro` → `dist/404.html`, which Firebase Hosting serves automatically under `cleanUrls`). *AC:* only non-draft entries listed; draft detail returns 404; an unknown route returns the 404 page with status 404 in the hosting emulator; each card links to its detail.
- **P2-06** Blog index + article page (typography, TOC, reading time hook owned by L3). *AC:* draft absent from listing and not built; metadata per article present.
- **P2-07** News page against a fixture of the `NewsItem` type until ADR-002 lands (depends on L5 for live data). *AC:* fixture-driven page renders approved/published items only, with source attribution; outbound links are rendered as anchors only when the value parses as `http(s)` (the contracts reject the rest, but the page must not pass a value straight into `href`), and carry `rel="noopener noreferrer"`.
- **P2-08** SEO: canonical URLs, OG/Twitter tags, `sitemap.xml`, `robots.txt`, JSON-LD for Article. *AC:* Astro `site` is configured from the owner's domain (decision 6) before any canonical is written; built output contains a sitemap listing every published route; every page has a unique title and description; no canonical or `og:url` value ends in `.html` or points at a redirect (grep the built HTML, then check one in the hosting emulator); OG image resolves.
- **P2-09** Accessibility and responsive evidence pass. *AC:* axe on every route with 0 critical/serious issues; keyboard-only walkthrough of nav, theme toggle, forms; results pasted.

## 5. Phase 3 — Content publishing (owner: L3, branch `feat/phase3-content`)

Depends on: P1 gate. Coordinates with L2 through lead: L3 owns `src/content.config.ts`, `src/content/**`, `src/lib/content/**`, `keystatic.config.ts`, `docs/CONTENT.md`; L2 owns the presentation components L3 renders into.

- **P3-01** Content collection schemas for blog and projects matching `docs/ARCHITECTURE.md` §5; three sample articles and two sample projects.
- **P3-02** Blog pipeline: tags/categories pages, pagination, reading time, related articles. *AC:* an invalid frontmatter (bad date, missing title) fails the build naming the file; pagination renders correct page counts.
- **P3-03** Project content and detail rendering incl. stack/links.
- **P3-04** Keystatic in local mode (`npm run dev` → `/keystatic`), fields mapped to the same schemas. *AC:* create + edit an entry in the browser, see it in the listing, and confirm the written file matches the schema; document the flow.
- **P3-05** ADR-001 revisit: measure what GitHub mode would cost (SSR or Keystatic Cloud) and present the trade-off to the owner; do not implement SSR unilaterally.
- **P3-06** Client-side search over blog/projects with a build-time index; no results and empty-query states handled, accessible combobox.
- **P3-07** `docs/CONTENT.md`: how to write, frontmatter reference, draft/publish flow, image handling.


P3-01 reported 2026-12-10 on `feat/phase3-content`. Its blocker and five review findings are closed: `6b67780` + `3b02ae8` validate the calendar day as written and audit the raw frontmatter text before YAML can roll an unquoted date (`auditedMarkdownLoader`, with the same audit re-run over `src/content/**` inside `npm test`), and `2bce26d` closes D2–D6 — a UTF-8 BOM no longer hides a file from the audit, block-scalar content is no longer read as mapping fields, a zone-less timestamp is rejected because the schema rule alone is unenforceable once YAML has interpreted it, unknown keys fail via `.strictObject`, and `stack` must be non-empty while `tags` may be empty. Lead verification on a clean clone of `2bce26d`: root `npm run verify` exit 0, and five probes — BOM plus unquoted `2026-02-30`, a block scalar containing a date-like line, a zone-less unquoted timestamp, an unknown `coverimage`, `stack: []` — give exit 1 / 0 / 1 / 1 / 1 exactly as reported. The reverse control matters as much as the probes: with the BOM strip disabled the same file builds green again, and restored it fails naming file, line and value. Independent review over `cff7846..2bce26d` accepted D2–D6 and then found **F1**, which I reproduced the same way — all four shapes build green with the day moved: a closing `---` at EOF with no trailing newline, a quoted mapping key, a lowercase-`t` timestamp, and a tab-separated timestamp, each a spelling the audit's regex does not know but js-yaml does. So my "D2 closed" was too strong: the BOM strip closed one hole in a family whose other members defeat the same regex. Ruling: take the value dialect from the parser instead of patching rows — one regex copied from YAML 1.1's timestamp production as the installed js-yaml implements it, pinned by a cross-check test asserting *the parser yields a `Date` ⟺ the regex says it would* — plus the three finding-side fixes (EOF, quoted key, base indentation, which also closes F2's false positive on a nested `seo:` mapping). F3 falls out of the copied dialect; F4 and F5 are a code comment and a clearer message, no behaviour change. Reviewing that ruling corrected it twice more, both reproduced by me: a **fifth** shape, `publishedAt: 2026-2-30` (one-digit month/day), builds green with the day moved; and F3 is a false *failure*, not a message bug — `+2`, `+02` and `-5` all carry a zone the parser accepts and the audit called zone-less. The parser is `yaml@2.9.1`, reached through `@astrojs/internal-helpers/dist/yaml.js` with `customTags: ['timestamp'], schema: 'core'`, so the production to copy is `node_modules/yaml/dist/schema/yaml-1.1/timestamp.js:78–83` — not js-yaml's, which requires two-digit month and day and would leave the fifth hole open. The cross-check corpus must be written unquoted, or a quoted row inverts the biconditional it is testing.

Rulings recorded the same day: the `@astrojs/mdx` integration stays on the content branch and Frontend merges it before P2-08's `site` edit, so the shared config is never edited blind; the schemas live in `src/lib/content/schemas.ts` with `content.config.ts` as loader-only wiring; the four §5 narrowings stand; blog `category` stays a free string and is deliberately not `NewsCategory`, because that union is a classifier's label set over untrusted RSS and tying editorial sections to it would couple the blog to the ingestion taxonomy — P3-02 derives category pages from the terms entries use and `docs/CONTENT.md` lists them. Two rules for other lanes: every content-schema claim must clear `apps/web/node_modules/.astro/data-store.json` first, because validation is memoised there and a schema mutation with a warm store still builds green (lead verified: `max(5)` mutation → exit 0 warm, exit 1 after `rm -rf`); and test evidence taken in a scratch clone needs `npm run build:shared` first, because `@profause-web/shared` resolves to `packages/shared/dist` (Frontend hit it on 2026-12-10). Frontend's render gate is satisfied on the lane branch — five collection-reading routes render all five entries at `48df2f7`, and a deliberately broken MDX body fails the build in both collections with the restore shown — so a broken body shipped green only on `main`, which reads no collections. It is now a committed check at `feat/phase2-public-site` `3b6237e` (`apps/web/scripts/render-gate.mjs`, reusing `scripts/verify/build.mjs` as its positive half so the expectation cannot drift between two versions of it): the expected set is derived from `src/content/**` with `draft` read from the frontmatter text, a syntax-error probe entry is written and deleted in a `finally` with the failure asserted to name it, `node_modules/.astro` is cleared before each build, and `git status --porcelain` is compared before and after. Lead-verified in a scratch clone of `387140a` with `packages/shared/dist` absent: gate exit 0 over 77 assertions, control A (route removed) exits 1 naming all three entries, tree restored. Root `verify` gains `npm -w apps/web run render-gate` as its last step, landing on that branch because the script and the wiring have to arrive together. Two notes for whoever reads the gate next: it compares the tree before and after its own run, so a stray file present beforehand is correctly not a failure; and its draft assertion is vacuous until the gate writes its own `draft: true` probe, which is now required rather than disclosed. Known gap: both sample projects ship without `repoUrl`/`liveUrl` until decision 2 is answered.

P3-02 landed at `e5a0c65` (7 modules, 5 test files, +956): publication filter, ordering, taxonomy, pagination, reading time and related scoring as pure functions, so pages decide none of it. Lead verified on a clean clone of that commit — root `npm run verify` exit 0, plus eight assertions of my own: a draft is excluded from `publishedPosts`, `blogTags`, `blogCategories`, `postsWithTag`, `postsInCategory`, `relatedPosts` and `adjacentPosts` while `allPosts` keeps it; ongoing projects sort above finished ones of the same vintage; `paginate` yields two pages for three items at size 2, no spurious page for an exact divisor, one empty page for an empty list and throws on `pageSize: 0`; `C#` and `C++` merge to one slug with the most-used spelling as its label; 220 words read as one minute and 221 as two; `compareText` orders by code unit. The template contract is routed to Frontend, whose pages must call these helpers rather than re-implementing the draft filter.
## 6. Phase 4 — Firebase services and admin (owner: L4, branch `feat/phase4-firebase`)

Depends on: P1 gate + P1-06 contracts. Owns `firestore.rules`, `firestore.indexes.json`, `storage.rules`, `apps/functions/src/{auth,storage}`, `apps/web/src/pages/admin/**`, `apps/web/src/lib/admin/**`.

- **P4-01** Auth: sign-in **with Google** (owner decision, 2026-12-10) and no email/password path, sign-out, session persistence, admin-claim check, `/admin` guarded route. *AC:* non-admin authenticated user sees "not authorized" and gets no data; admin sees the dashboard; rules tests prove denial.
- **P4-02** Firestore data model + indexes for `news`, `sources`, `reviewEvents`, matching §5 and the invariants. *AC:* indexes file validates; every query used in the dashboard has its index committed.
- **P4-03** Repository layer for news/editorial reads and writes over the client SDK, all errors surfaced to UI state.
- **P4-04** Security rules with emulator tests: public reads limited to published; writes admin-only; `reviewEvents` append-only; no client write to `status: published` without the admin claim. *AC:* `firebase emulators:exec --only firestore 'npm -w apps/web test:rules'` green with ≥12 assertions incl. negative cases.
- **P4-05** Storage rules + admin image upload (cover images). *AC:* unauthenticated and non-admin uploads denied, `image/*` and ≤5 MB enforced, rules tests cover both.
- **P4-06** Admin dashboard CRUD: news list with filters by status/source/category, item editor, approve/reject/publish/unpublish actions writing `reviewEvents`, source management (enable/disable, add feed).
- **P4-07** Review history view per item and a source-health panel.

P4-02/P4-04 reported 2026-12-10 (`de32fe5..d21590d`, 12 files, +1226) and **merged to `main` @ `b705ff2`** so Phase 5 branches from a green default branch. Accepted on the lead's own run, not the author's report: `firebase emulators:exec --only firestore 'npm -w apps/web run test:rules'` on `d21590d` → 24/24, exit 0, denials surfacing as `PERMISSION_DENIED` with rules lines (`L90/L96/L102` writes, `L107/L116/L123` for `reviewEvents`); an independent mutation probe (`isAdmin()` → `isSignedIn()`) fails exactly the four non-admin denial tests and goes green again on restore; `firestore.indexes.json` read against `apps/web/src/lib/admin/queries.ts` specs (the coverage check is static because the emulator serves any query without an index). Design rulings recorded here for Phase 5: `news` doc id **is** the contract `id`, which ingestion must set to the fingerprint, so invariant 1 is a storage property; identity fields are immutable on update; public reads are gated on the field a list query must filter, so an unfiltered query is denied whole; `reviewEvents` have no update or delete rule; news deletion is denied on the client. Merging exposed **F16**.
P4-01/03/05/06/07 reported 2026-12-10 (`979723a..7883d5f`, 30 files, +3186) — accepted on my own runs: `emulators:exec --only firestore,storage` → 44/44 (24 rules, 12 repository, 8 storage), `emulators:exec --only auth` → 7/7, root `verify` exit 0 with 33 check files and 35 + 55 + 48 tests; plus one probe the lane did not run, the storage size limit moved 5 MB → 10 MB, which fails exactly `may not upload more than 5 MB` and nothing else. **Two lead decisions the report asked for, both recorded here and in `ARCHITECTURE.md`:** (a) ADR-003 amended to allow `firebase-admin` as a second externalised runtime dependency, declared with an exact version, so the `bootstrapAdminClaim` recovery callable can be exported — declaring it removes the unverified assumption that the Node 22 runtime provides it, since nothing on this host can deploy; `deploy.test.ts` must pin the two-package set exactly. (b) `NewsItem` gains `coverImage?: string`, an editorial and mutable field with the blog cover's narrowing (`/…` not `//…`, or an absolute http(s) URL) — the alternative, associating a cover only by its Storage path, leaves the public site unable to resolve it because listing the bucket is denied. P4-01's browser half still waits on the owner's console step.

## 7. Phase 5 — Automated news (owner: L5, branch `feat/phase5-news-ingestion`)

Depends on: P4-02/04 contracts accepted and ADR approval of the news schema. Owns `apps/functions/src/news/**`, `packages/shared` **additions** (lead-approved), `docs/NEWS.md`.

- **P5-01** Source registry read from Firestore `sources`, with validation and a seeded default set (public feeds only).
- **P5-02** Fetch + parse RSS/Atom with timeouts, per-source failure isolation, HTML stripped and text escaped.
- **P5-03** Dedupe by `canonicalUrl` and `fingerprint`, idempotent re-runs. *AC:* running twice over the same fixtures creates zero new documents; URL variants (tracking params, http/https, trailing slash, AMP) collapse to one; a second document with an existing `canonicalUrl` is rejected by a test, not only by luck (invariant 1).
- **P5-04** Category classification from source mapping + keyword rules; documented, deterministic, unit-tested. No LLM call in v1 unless the owner asks.
- **P5-05** Scheduled collection function (e.g. every 6 h) with batching, per-run limits, structured logs and a run summary document.
- **P5-06** Editorial actions with `reviewEvents` and state transitions; no path sets `published` without an explicit human action. *AC:* a test asserts that ingestion writes new items as `pending_review` and that no ingestion code path can set `approved`, `rejected` or `published` (invariant 2); `reviewEvents` documents are never updated or deleted (invariant 4).
- **P5-07** ADR-002 implementation: publish → snapshot/rebuild path, with the nightly refresh; document latency.
- **P5-08** Tests use recorded fixtures and the emulator; **no network in tests**. *AC:* `npm -w apps/functions test` passes offline (`--offline`/no DNS assertion documented).

## 8. Phase 6 — CI/CD, security, release (owner: L6, branch `feat/phase6-ci-release`)

- **P6-01** `ci.yml`: install (cached), `npm run verify`, rules tests, artifact upload, on PRs and main.
- **P6-02** Branch protection requirements documented; required checks listed.
- **P6-03** Deploy workflow: only from `main`, requires CI green, uses `FIREBASE_SERVICE_ACCOUNT_JSON` from GitHub Secrets, deploys hosting + functions + rules; concurrency guard.
- **P6-04** Functions deployment verified (emulator + real project once credentials exist).
- **P6-05** Accessibility/responsive/Lighthouse checks in CI with budgets (perf ≥ 90, a11y = 100 on key routes).
- **P6-06** Firebase budget alert + rollback procedure (hosting release rollback, rules rollback, functions rollback).
- **P6-07** `docs/DEPLOYMENT.md`: prerequisites, environments, secrets, first deploy, rollback, troubleshooting. Run it once end to end.
- **P6-08** Release validation matrix: every DoD line in `PLAN.md` §7 mapped to evidence (command, artifact, or link).

## 9. Owner decisions needed (blocking later phases, not Phase 1)

1. **Firebase project** — **answered 2026-12-10**: existing project `profause-web` (project number `529026543852`), already carrying one web app (`1:529026543852:web:6064622efd0a3430f935c9`, display name `web`). The Firebase CLI on this machine is authenticated as `profause@gmail.com`, which sees the project. **Still open:** billing — the Blaze plan and the account that owns it were not confirmed, and Functions deploy (P6-03) and its service account need it. **Answered 2026-12-10 (later the same day):** the **Cloud Functions API is enabled** on `profause-web` — `functions:list` returns HTTP 200 with 0 functions, where the same call had returned 403 `SERVICE_DISABLED` hours earlier — and the owner confirmed the Blaze plan. Blaze is taken on the owner's word; it cannot be read from this CLI without deploying, and P6-03's first deploy is what proves it.
2. **GitHub repository**: where should `profause-web` live (owner/name, public or private)? Needed for Keystatic GitHub mode, CI and the deploy dispatch.
3. **Sign-in method** — **answered 2026-12-10**: Google, through the Firebase Auth Google provider; no email/password. **Administrator, also answered 2026-12-10:** `profause@gmail.com`, a single account (ADR-004 records the consequences: keep the address in env/config, and the bootstrap allow-list is the recovery path if that account is ever lost). **Owner action still open:** enable the Google provider on `profause-web` and add `profause.online` to the authorized domains; this host's CLI cannot manage identity providers.
4. **Keystatic in production**: local-only editing plus git (ADR-001 default), SSR-hosted Keystatic, or Keystatic Cloud? Local-only needs no extra infrastructure but means editing MDX on this machine, not in the deployed browser.
5. **News freshness tolerance**: nightly rebuild (static, SEO-friendly, up to ~24 h delay) or client-side fetch (instant, weaker SEO)? ADR-002 default is nightly + publish dispatch.
6. **Domain for `site`** — **answered 2026-12-10**: apex `profause.online`. `site: 'https://profause.online'` (no `www`), so canonicals, `og:url` and the sitemap use the apex with `https`, and hosting redirects the `www` and `.html` forms to it. P2-08 is unblocked.
7. **Still unanswered, not blocking Phase 2/3/4 code:** where the GitHub repository lives (item 2), Keystatic in production (item 4), news freshness (item 5 — ADR-002 default applies unless overruled), and the Blaze plan (item 1).

## 10. Task report format (required from every agent)

```
Task ID and title:
Assigned agent:
Status: done | blocked | needs review
Branch / worktree:
Files created or modified:
Implementation summary:
Tests executed and results (command + output):
Acceptance criteria status (one line each, with evidence):
Blockers and dependencies:
Remaining work:
```

## 11. Status board

| ID | Owner | State |
|---|---|---|
| P0-01…P0-05 | Me | done |
| P1-01…P1-09 | SWE | done — merged `4e644f5` (2026-12-10); P1-07 residual accepted and then **closed 2026-12-10** once the owner enabled the Cloud Functions API (`functions:list` 200, 0 functions); F13 closed `1e46537`, F14 closed `04fd9db`, F15 cosmetic open |
| P2-01…P2-09 | L2 (Frontend) | dispatched 2026-12-10 — branch `feat/phase2-public-site` |
| P3-01…P3-07 | L3 (Content) | dispatched 2026-12-10 — branch `feat/phase3-content`; P3-01 D2–D6 closed at `2bce26d`, review then found F1 (five YAML spellings still silent; lead reproduced), dialect fix in flight; P3-02 helpers at `e5a0c65` verified by the lead, contract routed to Frontend |
| P4-01…P4-07 | L4 (Firebase) | dispatched 2026-12-10 — branch `feat/phase4-firebase`; decisions 1 and 3 both answered; **P4-02/P4-04 merged `b705ff2`** on the lead's own run, P4-01/03/05/06/07 in flight; F16 open; the Google-provider console step is the only owner action left |
| P5-01…P5-08 | L5 | **unblocked 2026-12-10** by `b705ff2` (contracts, doc ids, `pending_review`-on-create) — L5 agent drafted for the owner to save, branch `feat/phase5-news-ingestion`; deploys wait only on Blaze being real, which P6-03's first deploy proves — the Cloud Functions API is enabled as of 2026-12-10 |
| P6-01…P6-08 | L6 | blocked on P1 gate + decisions 1,2 |
