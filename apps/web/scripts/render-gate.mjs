/**
 * Render gate — a broken entry body must fail the build, and a sound one must
 * produce a page (P3-01 cross-lane criterion).
 *
 * Usage: npm -w apps/web run render-gate
 *
 * The positive half — "every non-draft entry has a page, no draft entry has one" —
 * is `scripts/verify/build.mjs`, which walks `src/content/{blog,projects}/**\/*.md{,x}`,
 * reads `draft` out of the frontmatter *text* (not out of a list, and not out of
 * `src/lib/content/**`), and compares that set against the HTML the build emitted. It
 * is the same implementation the Phase 2 report cites, reused here rather than copied,
 * so the expectation cannot drift between two versions of the same check.
 *
 * It also writes a draft probe per collection — `draft: true`, valid body — for the
 * length of one build, because the two collections are filtered by different functions: the draft assertions are vacuous against a content directory that holds no
 * drafts (the artifact check says so itself — "no drafts present to test with"), and a
 * check that never met its subject proves nothing.
 *
 * What this script adds is the negative control: a temporary entry whose *body* is a
 * syntax error, built for real. `<Missing />` (a missing component) only fails at
 * render time; a mismatched closing tag fails in the MDX transform and names the file,
 * line and column, which is the diagnostic an author actually needs. The probe is
 * written immediately before the build and deleted in a `finally`, and the script
 * refuses to start if the path already exists, so a crashed earlier run is visible
 * instead of being silently adopted as content.
 *
 * Two rules this script exists to keep:
 *   - `apps/web/node_modules/.astro` is deleted before every build. Astro memoises
 *     content validation in `data-store.json` (GUIDES/ENGINEERING_PHILOSOPHY.md
 *     §Proving a check); with a warm store the second build measures the first.
 *   - the working tree is restored exactly: `git status --porcelain` before and after
 *     must be equal, and both are printed so a run that quietly left a probe behind
 *     cannot look green.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const webDir = dirname(dirname(fileURLToPath(import.meta.url)));
const repoRoot = dirname(dirname(webDir));
const contentDir = join(webDir, 'src', 'content');
const distDir = join(webDir, 'dist');
const storeDir = join(webDir, 'node_modules', '.astro');
const buildScript = join(webDir, 'scripts', 'verify', 'build.mjs');
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';

const PROBE_ID = 'zz-render-gate-probe';
const probePath = join(contentDir, 'blog', `${PROBE_ID}.mdx`);
const probeRelPath = relative(repoRoot, probePath);

/** The broken line, kept as a constant so the report prints exactly what was written. */
const BROKEN_BODY = '<div></span>';
const PROBE_SOURCE = `---
title: Render gate probe
description: Written and deleted by apps/web/scripts/render-gate.mjs. Never commit this file.
publishedAt: 2026-01-01
author: render-gate
tags: [probe]
category: probe
draft: false
---

The closing tag below does not match the opening tag on the same line.

${BROKEN_BODY}
`;

/**
 * The draft probes: one per collection, because `publishedPosts` and `publishedProjects`
 * are different functions and a draft in one says nothing about the other. Valid in
 * every field, `draft: true`, valid body — these test the filter, not the parser.
 */
const DRAFT_PROBES = [
  {
    collection: 'blog',
    id: 'zz-render-gate-draft',
    source: `---
title: Render gate draft article probe
description: A draft written and deleted by apps/web/scripts/render-gate.mjs. Never commit it.
publishedAt: 2026-01-02
author: render-gate
tags: [probe]
category: probe
draft: true
---

This article is a draft. It must produce no page and no listing entry; if either
appears, the pages' draft filter has stopped filtering.
`,
  },
  {
    collection: 'projects',
    id: 'zz-render-gate-draft',
    source: `---
title: Render gate draft project probe
summary: A draft written and deleted by apps/web/scripts/render-gate.mjs. Never commit it.
stack: [probe]
startDate: 2026-01-02
draft: true
---

This project is a draft. It must produce no page and no listing entry; if either
appears, the pages' draft filter has stopped filtering.
`,
  },
].map((probe) => {
  const file = join(contentDir, probe.collection, `${probe.id}.mdx`);
  return { ...probe, path: file, relPath: relative(repoRoot, file) };
});

let failures = 0;
function check(name, ok, detail = '') {
  if (!ok) {
    failures += 1;
  }
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail === '' ? '' : ` — ${detail}`}`);
}

function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, encoding: 'utf8' });
  return { status: result.status, output: `${result.stdout ?? ''}${result.stderr ?? ''}` };
}

/** Astro caches content validation; a warm store would make the next build a lie. */
function clearStore() {
  rmSync(storeDir, { recursive: true, force: true });
}

function build() {
  clearStore();
  return run(npm, ['run', 'build', '--silent'], webDir);
}

function gitStatus() {
  const result = run('git', ['status', '--porcelain'], repoRoot);
  return result.output
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line) => line !== '')
    .sort();
}

function printLines(output, predicate) {
  for (const line of output.split('\n')) {
    if (predicate(line)) {
      console.log(`  | ${line.trim()}`);
    }
  }
}

// The probe must not be adopted from a previous run: if it is there, this run did not
// write it, and a build failure would then prove nothing about what is on disk.
for (const leftover of [probeRelPath, ...DRAFT_PROBES.map((probe) => probe.relPath)]) {
  if (existsSync(join(repoRoot, leftover))) {
    console.log(`FAIL preflight: ${leftover} already exists`);
    console.log('  A previous run left it behind (or it was committed by mistake).');
    console.log(`  Inspect it, then delete it: rm ${leftover}`);
    process.exit(1);
  }
}

// A scratch clone has no built workspace package; `@profause-web/shared` resolves
// through `packages/shared/dist`, so a build claim without it measures nothing.
if (!existsSync(join(repoRoot, 'packages', 'shared', 'dist'))) {
  console.log('building @profause-web/shared (packages/shared/dist is absent)');
  const shared = run(npm, ['run', 'build:shared', '--silent'], repoRoot);
  if (shared.status !== 0) {
    console.log(shared.output);
    console.log('FAIL preflight: @profause-web/shared failed to build');
    process.exit(1);
  }
}

const before = gitStatus();
console.log(`git status before: ${before.length} line(s)`);
for (const line of before) {
  console.log(`  ${line}`);
}

// Print what is about to be injected *before* any result, so a run that never wrote
// the file cannot be mistaken for a passing negative control.
console.log(`\ninjecting ${probeRelPath}`);
console.log(`  frontmatter: valid (draft: false, so the page is built)`);
console.log(`  body:        ${BROKEN_BODY}   ← mismatched closing tag, an MDX transform error`);

try {
  writeFileSync(probePath, PROBE_SOURCE, 'utf8');
  check('probe written to disk', existsSync(probePath), probeRelPath);

  const negative = build();
  check('negative control: the build fails', negative.status !== 0, `exit ${negative.status}`);
  check(
    'negative control: the failure names the probe file',
    negative.output.includes(`${PROBE_ID}.mdx`),
  );
  check(
    'negative control: it fails in the MDX transform, with file:line:column',
    /Unexpected closing tag/.test(negative.output) &&
      new RegExp(`${PROBE_ID}\\.mdx:\\d+:\\d+`).test(negative.output),
  );
  console.log('  diagnostic:');
  printLines(
    negative.output,
    (line) => line.includes(PROBE_ID) || line.includes('Unexpected closing tag'),
  );
  check(
    'negative control: no HTML was emitted for the probe',
    !existsSync(join(distDir, 'blog', PROBE_ID, 'index.html')),
  );
} finally {
  // Restore before any other assertion can exit non-zero.
  if (existsSync(probePath)) {
    unlinkSync(probePath);
  }
}

check('probe removed from the content directory', !existsSync(probePath), probeRelPath);

// Positive half. The draft probes exist for exactly this build: without a draft on
// disk, "no draft entry has a page" and "no draft title appears on the index" pass on
// an empty set, and a check that never met its subject is the failure this repository
// keeps paying for.
for (const probe of DRAFT_PROBES) {
  console.log(`\ninjecting ${probe.relPath}`);
  console.log('  frontmatter: valid, draft: true — a page or a listing entry is a leak');
  console.log('  body:        valid prose');
}

try {
  for (const probe of DRAFT_PROBES) {
    writeFileSync(probe.path, probe.source, 'utf8');
    check(`draft probe written: ${probe.collection}`, existsSync(probe.path), probe.relPath);
  }

  const positive = build();
  check('build with the drafts present', positive.status === 0, `exit ${positive.status}`);
  if (positive.status !== 0) {
    // Print the tail rather than filtered lines: an unexpected failure (bad YAML in a
    // probe, a patched route) has no "ERROR" prefix, and dropping that output is how a
    // failing build gets read as a passing control.
    console.log('  build output (last 15 lines):');
    for (const line of positive.output.trimEnd().split('\n').slice(-15)) {
      console.log(`  | ${line}`);
    }
  }

  for (const probe of DRAFT_PROBES) {
    check(
      `${probe.collection} draft probe: no HTML was emitted for it`,
      !existsSync(join(distDir, probe.collection, probe.id, 'index.html')),
    );
  }

  // The artifact check runs while the drafts are still on disk, so its draft
  // assertions meet a real draft instead of printing "no drafts present to test with".
  const artifacts = run(process.execPath, [buildScript, distDir, contentDir], repoRoot);
  console.log('\nbuilt-output checks (scripts/verify/build.mjs):');
  for (const line of artifacts.output.split('\n')) {
    if (line.trim() !== '') {
      console.log(`  ${line.trim()}`);
    }
  }
  // Two assertions, not one. The aggregate used to be named after the entry↔page
  // assertion, so every unrelated failure inside build.mjs — a sitemap contradiction, a
  // robots.txt one — reported itself as a draft/page defect and sent the reader to the
  // wrong subsystem (F29). The gate's own verdict is now named as the gate, and the
  // entry↔page assertion is judged on its own line in build.mjs's output, so a failure
  // elsewhere leaves it green and says where to look.
  const failing = artifacts.output
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('FAIL'));
  check(
    'the built-output gate passed (scripts/verify/build.mjs exited 0)',
    artifacts.status === 0,
    failing.length === 0
      ? ''
      : `${failing.length} failing assertion(s), first: ${failing[0].slice(0, 100)}`,
  );
  check(
    'every non-draft entry has a page, no draft entry has one',
    !artifacts.output.includes('FAIL every non-draft entry has a page, no draft entry has one'),
    failing.length === 0 ? '' : 'judged on that line alone, not on the gate as a whole',
  );

  // Per collection, judged on that collection's own line. One assertion over the whole
  // output was my first version and it went red on the projects line, which was right:
  // dismissing it would have hidden exactly the gap this per-collection probe closes.
  for (const probe of DRAFT_PROBES) {
    const line =
      artifacts.output
        .split('\n')
        .find((candidate) =>
          candidate.includes(`${probe.collection}: no draft entry has a page`),
        ) ?? '';
    check(
      `${probe.collection}: the draft assertion judged a real draft, not an empty set`,
      line.includes(probe.id),
      line.trim() === '' ? 'the check produced no line at all' : line.trim(),
    );
  }
} finally {
  for (const probe of DRAFT_PROBES) {
    if (existsSync(probe.path)) {
      unlinkSync(probe.path);
    }
  }
}

for (const probe of DRAFT_PROBES) {
  check(`draft probe removed: ${probe.collection}`, !existsSync(probe.path), probe.relPath);
}

const after = gitStatus();
console.log('\ngit status after:');
for (const line of after) {
  console.log(`  ${line}`);
}
check(
  'the working tree is exactly as it was found',
  before.join('\n') === after.join('\n'),
  before.length === after.length && before.join() === after.join() ? '' : 'tree changed',
);

console.log(failures === 0 ? '\nrender gate passed' : `\n${failures} render-gate check(s) failed`);
if (failures > 0) {
  process.exitCode = 1;
}
