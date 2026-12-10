# profause-web

Personal engineering site: a statically generated Astro front end for articles, projects and
curated engineering news. Firebase collects and stores news; only items a human has published
are public. There is **no authentication anywhere** — no sign-in, no accounts, no admin route —
and editorial work happens through a local CLI, not a deployed dashboard (ADR-006).

Status: Phases 1–4 landed; Phase 4R removes Phase 4's authentication (owner decision,
2026-12-10) and Phase 5 adds news ingestion — see `docs/BACKLOG.md`.

- `PLAN.md` — product objective, phases, definition of done.
- `docs/ARCHITECTURE.md` — boundaries, shared contracts (§5), environment contract (§6), ADRs.
- `docs/BACKLOG.md` — tasks with acceptance criteria per phase.
- `AGENTS.md` — rules every agent (and human) follows in this repository.

## Prerequisites

| Tool         | Version                                                   | Notes                                                      |
| ------------ | --------------------------------------------------------- | ---------------------------------------------------------- |
| Node.js      | `>= 22.23.4` (`.nvmrc` pins `26`; developed on 26.8.1)    | `nvm use` picks up `.nvmrc`                                |
| npm          | `>= 10`                                                   | npm workspaces; pnpm is not used (ADR-003)                 |
| Firebase CLI | pinned: `firebase-tools` `15.39.0` (root devDependencies) | run it as `npx firebase`; needed for emulators and deploys |

Cloud Functions deploy with the Node.js 22 runtime (`firebase.json`), so `apps/functions`
declares `"engines": { "node": "22" }`. npm prints an `EBADENGINE` warning on newer local
Node versions; it is expected and does not affect the local build.

## Install and run

```bash
npm ci                                  # installs every workspace, builds packages/shared
cp .env.example apps/web/.env           # local placeholder environment, never committed
npm run dev                             # Astro dev server on http://localhost:4321
```

The build fails fast, naming the missing key, if a required `PUBLIC_*` variable is absent — the
public environment is validated while `astro.config.mjs` loads, so `dev`, `check` and `build`
share the same check.

## Commands

| Command                                   | What it does                                                                        |
| ----------------------------------------- | ----------------------------------------------------------------------------------- |
| `npm run dev`                             | Astro dev server for `apps/web`                                                     |
| `npm run build`                           | `packages/shared` → `apps/web` (static `dist/`) → `apps/functions` (`lib/index.js`) |
| `npm run check`                           | TypeScript: shared, web (`astro check`) and functions                               |
| `npm run lint`                            | ESLint (flat config, typescript-eslint)                                             |
| `npm run format` / `npm run format:check` | Prettier write / verify                                                             |
| `npm test`                                | Vitest in every workspace                                                           |
| `npm run verify`                          | `format:check` + `lint` + `check` + `test` + `build` + `render-gate` — the gate     |
| `npm -w apps/web run render-gate`         | Two builds: every entry must render, and a deliberately broken probe must not       |
| `npm -w apps/web run check:browser`       | axe, keyboard, search, responsive, theme and links in a real browser — see below    |

Run a single workspace with `-w`, for example `npm -w apps/web run build`.

### Render gate

`npm -w apps/web run render-gate` is the last step of `npm run verify`. It deletes
`apps/web/node_modules/.astro` first, because Astro memoises content validation there and a stale
store can make a broken entry look fine; then it builds with the real content, checks the output with
`apps/web/scripts/verify/build.mjs`, and builds a second time with a probe entry whose MDX body is
broken. The point of the second build is the failure: it must exit non-zero, inside the MDX transform,
naming `zz-render-gate-probe.mdx:<line>:<column>`. The probe is removed afterwards and the gate fails
if the working tree differs from what it found.

### Browser checks

`npm -w apps/web run check:browser` runs the six scripts in `apps/web/scripts/verify/` against the
built site in a real browser — axe in both colour schemes, keyboard navigation, the search combobox,
responsive layout at 320/375/768/1280 px, the theme toggle, and every internal link — and prints one
PASS/FAIL line per assertion. `search.mjs` re-runs axe with the result listbox open, because the
standard sweep only ever sees `/search` in its empty state, where the options and the live region are
not in the DOM yet.

```bash
npx playwright install chromium   # once per machine or CI image; Chromium is the only browser driven
npm run build                     # it serves dist, it does not build it
npm -w apps/web run check:browser # optional: name routes, e.g. -- /blog/tags/typescript
```

It needs **port 5599** (it serves `apps/web/dist` with `astro preview` on `localhost`, not
`127.0.0.1`, and fails fast if something already answers there). Measured here: **about 24 seconds**
end to end, 22 routes, 224 assertions and one deliberate `SKIP` — the `/about/` trailing-slash
redirect belongs to `firebase.json`, not to the app. It is **not** part of `npm run verify`, which has
to run hermetically on a machine with no browser installed.

## Environment

Every key is documented in `.env.example` (the only env file in git) and validated with zod:

| Key                             | Scope                    | Public | Validated by                             |
| ------------------------------- | ------------------------ | ------ | ---------------------------------------- |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | CI build step, local CLI | **no** | CI / `tools/editorial`, never `apps/web` |
| `EDITORIAL_OPERATOR`            | local CLI                | **no** | `tools/editorial`                        |
| `FUNCTIONS_*` secrets           | Functions runtime        | **no** | Firebase Secret Manager                  |

`apps/web` has no runtime environment of its own: the site is static and reads git at build time,
so there is no public Firebase config to supply. Real credentials belong in your shell, in GitHub
Secrets or in Firebase Secret Manager — never in the repository.

## Directory map

```
apps/web/            Astro app: public site (static output, no admin routes)
apps/functions/      Cloud Functions, bundled to lib/index.js with esbuild
tools/editorial/     local editorial CLI (Admin SDK) — never deployed
packages/shared/     types + zod schemas shared by web, functions and the CLI
docs/                ARCHITECTURE.md, BACKLOG.md (lead-owned)
firebase.json        hosting, functions, firestore, storage, emulator ports
firestore.rules      published-only public reads, every client write denied
storage.rules        public cover reads only, every client write denied
```

## Why `apps/functions` lists no workspace package

Cloud Build uploads `apps/functions` and installs its dependency tree outside the workspace, and
`npm install --omit=dev` still resolves `devDependencies` to build that tree. A private workspace
package such as `@profause-web/shared: "*"` therefore 404s against the registry even as a dev
dependency, which fails the deploy. The deployable manifest therefore names no workspace package:
`firebase-functions` is the only runtime dependency, `zod` stays a devDependency, and
`apps/functions/src/deploy.test.ts` pins both rules. esbuild inlines what the runtime imports, so
it inlines `zod` and the shared contracts **once Functions import them (Phase 5)**; today
`apps/functions/lib/index.js` is 2316 bytes and exports `health` only. npm still links every
workspace into the root `node_modules`, so `npm run check` and `npm test` resolve
`@profause-web/shared` normally. When that first runtime import lands, re-prove the bundle rather
than trusting esbuild: copy the directory, `npm install --omit=dev` in the copy, and `require()` the
built entry point (ADR-003).

## How to add an article

_Placeholder — filled in by lane L3 in Phase 3 (P3-07, `docs/CONTENT.md`)._ Articles will live as
MDX under `apps/web/src/content/blog/`, validated by `apps/web/src/content.config.ts`, editable
through Keystatic in local mode (`npm run dev` → `/keystatic`).

## Firebase

`.firebaserc.example` names the real project (`profause-web`), and so do the emulator commands
below. Keep it real: an emulator run whose project id resolves to nothing still boots and exits 0,
so a stale name breaks nothing today and misleads whoever trusts it later. Copy the file to
`.firebaserc` only to work against a project of your own; `.gitignore` keeps `.firebaserc`,
`*-adminsdk-*.json` and any `*service-account*.json` / `*serviceaccount*.json` out of the
repository.

`.env.example` follows the same rule: the project id and storage bucket name the real
project, and no key is a real secret. The keys, their scopes and how each is validated are in
`docs/ARCHITECTURE.md` §6.

```bash
npx firebase emulators:start --only firestore --project profause-web
npm -w apps/web run build                    # hosting serves apps/web/dist
npx firebase emulators:start --only hosting --project profause-web
```

The CLI is pinned rather than inherited from `PATH`: `firebase-tools` `15.39.0` is an exact
root `devDependency`, so `npx firebase …` runs the version this repository was tested with and
`npx firebase --version` prints it. The npm scripts call `npx --no-install firebase …`, so a
missing pin is an error instead of a silent download or a fallback to whatever is installed
globally. Every emulator suite in `apps/functions` documents the same invocation; the build
order in front of them matters and is explained in `docs/FIREBASE.md` §5.

The hosting emulator listens on **5050**, not Firebase's default 5000: macOS hands 5000 to the
AirPlay Receiver (`ControlCenter`), so the default port fails with `port taken`. Hosting serves
clean URLs without a trailing slash (`cleanUrls`, `trailingSlash: false` in `firebase.json`), and
Astro is configured to match (`trailingSlash: 'never'`, `build.format: 'file'`), so an internal
link such as `/blog/post` is answered with 200 instead of a 301.

Deployment, secrets and rollback are documented in `docs/DEPLOYMENT.md` (Phase 6).
