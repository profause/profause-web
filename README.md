# profause-web

Personal engineering site: a statically generated Astro front end for articles, projects and
curated engineering news, with a Firebase-backed review workflow and an admin dashboard.

Status: **Phase 1 (foundation)**. The public site, content pipeline, admin dashboard and news
ingestion land in Phases 2–6 — see `docs/BACKLOG.md`.

- `PLAN.md` — product objective, phases, definition of done.
- `docs/ARCHITECTURE.md` — boundaries, shared contracts (§5), environment contract (§6), ADRs.
- `docs/BACKLOG.md` — tasks with acceptance criteria per phase.
- `AGENTS.md` — rules every agent (and human) follows in this repository.

## Prerequisites

| Tool         | Version                                                | Notes                                      |
| ------------ | ------------------------------------------------------ | ------------------------------------------ |
| Node.js      | `>= 22.23.4` (`.nvmrc` pins `26`; developed on 26.8.1) | `nvm use` picks up `.nvmrc`                |
| npm          | `>= 10`                                                | npm workspaces; pnpm is not used (ADR-003) |
| Firebase CLI | any recent version                                     | only needed for emulators and deploys      |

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
| `npm run verify`                          | `format:check` + `lint` + `check` + `test` + `build` — the gate for a branch        |

Run a single workspace with `-w`, for example `npm -w apps/web run build`.

## Environment

Every key is documented in `.env.example` (the only env file in git) and validated with zod:

| Key                                                  | Scope              | Public         | Validated by                |
| ---------------------------------------------------- | ------------------ | -------------- | --------------------------- |
| `PUBLIC_FIREBASE_API_KEY` … `PUBLIC_FIREBASE_APP_ID` | `apps/web` build   | yes, by design | `apps/web/src/lib/env.ts`   |
| `FUNCTIONS_ADMIN_EMAILS`                             | Functions runtime  | no             | `apps/functions/src/env.ts` |
| `FIREBASE_SERVICE_ACCOUNT_JSON`                      | CI build step only | **no**         | CI, never `apps/web`        |

For local development copy `.env.example` to `apps/web/.env`; real credentials belong in your
shell, in GitHub Secrets or in Firebase Secret Manager — never in the repository.

## Directory map

```
apps/web/            Astro app: public site + /admin (static output)
apps/functions/      Cloud Functions, bundled to lib/index.js with esbuild
packages/shared/     types + zod schemas shared by web and functions
docs/                ARCHITECTURE.md, BACKLOG.md (lead-owned)
firebase.json        hosting, functions, firestore, storage, emulator ports
firestore.rules      deny-by-default placeholder until P4-04
storage.rules        deny-by-default placeholder until P4-05
```

## How to add an article

_Placeholder — filled in by lane L3 in Phase 3 (P3-07, `docs/CONTENT.md`)._ Articles will live as
MDX under `apps/web/src/content/blog/`, validated by `apps/web/src/content.config.ts`, editable
through Keystatic in local mode (`npm run dev` → `/keystatic`).

## Firebase

`.firebaserc.example` holds the development project placeholder. Copy it to `.firebaserc` and set
your own project id; `.firebaserc` and every service-account file stay untracked.

```bash
firebase emulators:start --only firestore --project profause-web-dev
```

Deployment, secrets and rollback are documented in `docs/DEPLOYMENT.md` (Phase 6).
