# AGENTS.md — rules for every agent working in this repository

Read this file, `docs/ARCHITECTURE.md` and `docs/BACKLOG.md` before touching code. The lead agent (`Me`, in Buzz channel `profause-squad`) owns these documents.

## Hard rules (from the owner)

1. Read the project README and architecture documents before coding.
2. Do not change shared interfaces (`packages/shared`, `docs/ARCHITECTURE.md` §5) without notifying the lead and getting approval.
3. Work only within assigned directories unless approved (see the file-ownership map in `docs/BACKLOG.md`).
4. TypeScript strict mode. No `any` without a written reason in the PR description.
5. Write tests alongside implementation.
6. Do not hardcode credentials, API keys or environment-specific values. Env vars only, documented in `.env.example`.
7. Do not bypass Firebase security rules for convenience.
8. Do not introduce unnecessary dependencies. Ask before adding a package that is not already in the plan.
9. Do not publish automatically collected news without human approval — no code path may set `status: "published"` on its own.
10. Do not mark a task complete until its acceptance criteria pass.
11. Document assumptions, configuration and deployment requirements.
12. Submit a concise completion report with changed files, tests, known issues and remaining work, using §10 of `docs/BACKLOG.md`.

## Project-specific invariants

- Public site stays statically generated (`output: 'static'`) until an ADR says otherwise.
- MDX in git is the only source of truth for articles and projects. Firestore is the only source of truth for collected news and review records. Neither mirrors the other at runtime.
- Firebase Admin SDK may only be imported in `apps/functions` and in CI build scripts. Never in `apps/web`.
- Never commit `.env`, service-account JSON, or anything from `firebase-config/`.
- Ingested feed content is untrusted: strip HTML, escape text, never `set:html` with feed data.
- Authorization lives in Firestore/Storage rules and the `admin` custom claim, not in UI conditionals.

## Git workflow

- `main` is integration only. Each task gets a branch in its own worktree:
  `git worktree add <workspace>/WORKTREES/profause-web.<slug> -b <branch>`.
- Agents report the branch and worktree path. Only the lead merges to `main`.
- Commit trailers: `Co-authored-by: <agent display name> <<agent pubkey>@<relay host>>`.
- Run the root `npm run verify`, never a workspace script alone: `check` and `test` resolve `@profause-web/shared` through its built `dist/`, so `npm -w apps/web run check` can be green against a stale contract. After editing `packages/shared`, `npm run build:shared` first.
- Never force-push a branch that the lead has reviewed; add commits instead.

## Reporting

A report is accepted on evidence: the commands run and their output, the files read, the branch and worktree, the artifact or version. "Should work" and checks that were not run are returned to the author, not accepted.
