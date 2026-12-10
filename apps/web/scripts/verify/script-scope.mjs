/**
 * Script scope for the artefact gate (P4R-06): which emitted bytes count as script, which
 * `<script>` tags are exempt as prose-in-a-script-tag, where a `src` may point, and
 * whether `dist` actually contains it.
 *
 * Extracted from `build.mjs` so a test can point the *same* predicate at a temporary
 * directory and assert the failures by id. A copy of the rule in a test file would stay
 * green over a gate that had stopped matching, which is the shape this phase exists to
 * remove.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, posix, relative } from 'node:path';

/** Prose in a script tag, by name. Everything else is scanned, including types nobody has thought of. */
export const PROSE_SCRIPT_TYPES = new Set(['application/ld+json']);

/** The site's own origin: the fourth spelling of it in the gate, kept local and literal (F50 unifies them). */
export const SITE_ORIGIN = 'https://profause.online';

/** One `<script>` tag's attributes as lowercase name → value, a bare name mapping to `''`. */
export function parseAttrs(attrs) {
  const parsed = new Map();
  for (const match of attrs.matchAll(
    /(?:^|\s)([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g,
  )) {
    const name = match[1].toLowerCase();
    // First spelling wins, as in a browser; a later `src` does not override an earlier.
    if (parsed.has(name)) continue;
    parsed.set(name, match[2] ?? match[3] ?? match[4] ?? '');
  }
  return parsed;
}

function walk(dir) {
  const found = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
      found.push(...walk(path));
    } else {
      found.push(path);
    }
  }
  return found;
}

const isEmpty = (body) => body.trim() === '';

/**
 * Every check this scope owns, as `{ id, ok, detail }`, in the order the gate prints them.
 * Four ids and no more: `the script scan reads scripts (a pass must not mean zero)`,
 * `no firebase in emitted script`, `no script tag loads from another origin`,
 * `every script src resolves to an emitted file`.
 */
export function scriptScopeChecks(distDir) {
  const emittedFiles = walk(distDir);
  const relativeToDist = (file) => relative(distDir, file).replaceAll('\\', '/');

  const scriptBodies = [];
  const inlineCensus = new Map();
  const exemptCensus = new Map();
  const externalScripts = [];

  // Case-insensitive: a `.JS` file is a script to a browser, and `probe.mjs` is one too.
  for (const file of emittedFiles.filter((name) => /\.(m?js)$/i.test(name))) {
    const body = readFileSync(file, 'utf8');
    // An empty file is not a body the scan could have read, and counting it as one is how
    // a scan passes over nothing.
    if (isEmpty(body)) continue;
    scriptBodies.push({ where: relativeToDist(file), body });
  }

  for (const file of emittedFiles.filter((name) => name.endsWith('.html'))) {
    const html = readFileSync(file, 'utf8');
    // `i`, because an uppercase <SCRIPT> is the same element to a browser.
    // Quote-aware, because a quoted value may contain `>`.
    for (const [, attrs, body] of html.matchAll(
      /<script\b((?:[^>"']|"[^"]*"|'[^']*')*)>([\s\S]*?)<\/script>/gi,
    )) {
      const attributes = parseAttrs(attrs);
      // A script loaded from elsewhere is scanned by nobody here: its body is empty and
      // the file it names need not be in `dist`. It is collected for the two rules below
      // instead of being counted as a second copy of the `.js` sweep.
      const src = attributes.get('src');
      if (src !== undefined) {
        externalScripts.push({ where: relativeToDist(file), src });
        continue;
      }
      const type = (attributes.get('type') ?? '').toLowerCase();
      const censusKey = type === '' ? 'untyped' : type.replace(/^application\//, '');
      if (PROSE_SCRIPT_TYPES.has(type)) {
        exemptCensus.set(censusKey, (exemptCensus.get(censusKey) ?? 0) + 1);
        continue;
      }
      // The census counts tags, so a type nobody has thought of is reported rather than
      // leaving scope; the scan counts content, so an empty body is not a body read.
      inlineCensus.set(censusKey, (inlineCensus.get(censusKey) ?? 0) + 1);
      if (isEmpty(body)) continue;
      scriptBodies.push({ where: `${relativeToDist(file)} (inline script)`, body });
    }
  }

  const census = [
    ...[...inlineCensus]
      .sort(([a], [b]) => (a === 'untyped' ? -1 : b === 'untyped' ? 1 : a.localeCompare(b)))
      .map(([type, count]) => `${type} ${count}`),
    ...[...exemptCensus].map(([type, count]) => `exempt ${type} ${count}`),
  ].join(', ');
  const jsBodies = scriptBodies.filter(({ where }) => !where.endsWith('(inline script)')).length;

  const mentionFirebase = scriptBodies.filter(({ body }) => /firebase/i.test(body));

  // Four clauses, in order, because `.origin` alone blesses three bugs: a browser reads
  // `src=""` as the document URL and `src="?q=1"` as a same-document fetch, so both are
  // "same origin" while loading nothing this gate knows about; and `javascript:`/`data:`
  // resolve to origin `null`, which must stay red rather than be read as "no origin to
  // compare". Clause three does that work: a source without a scheme is not a URL this
  // rule can reason about, so it fails before any origin is parsed.
  const isSameOrigin = (src) => {
    if (src.trim() === '') return false;
    if (src.startsWith('/')) return !src.startsWith('//');
    if (!/^[a-z][a-z0-9+.-]*:/i.test(src)) return false;
    try {
      return new URL(src, SITE_ORIGIN).origin === SITE_ORIGIN;
    } catch {
      return false;
    }
  };
  const foreignScripts = externalScripts.filter(({ src }) => !isSameOrigin(src));

  // A different question from the origin rule: "is this loaded from somewhere else?" is
  // not "does this artefact contain it?". A same-origin `src="/_astro/missing.js"` is ours
  // and still loads nothing, and a remote URL is neither read by the `.js` sweep nor
  // present under `dist`. So every `<script src>` must resolve — relative to the page that
  // names it — to a file the build emitted.
  const distFile = new Set(emittedFiles.map(relativeToDist));
  const decodeSafely = (path) => {
    try {
      return decodeURIComponent(path);
    } catch {
      return path;
    }
  };
  const resolveInsideDist = (src, page) => {
    const path = src.split(/[?#]/)[0];
    if (path === '' || path.startsWith('//')) return null;
    if (/^[a-z][a-z0-9+.-]*:/i.test(path)) {
      let url;
      try {
        url = new URL(path);
      } catch {
        return null;
      }
      if (url.origin !== SITE_ORIGIN) return null;
      return url.pathname.replace(/^\/+/, '');
    }
    const base = path.startsWith('/') ? '/' : `/${posix.dirname(page)}/`;
    const resolved = posix.normalize(posix.join(base, path));
    return resolved.startsWith('/') ? resolved.slice(1) : null;
  };
  const unresolved = externalScripts
    .map(({ where, src }) => ({ where, src, target: resolveInsideDist(src, where) }))
    .filter(
      ({ target }) =>
        target === null || !(distFile.has(target) || distFile.has(decodeSafely(target))),
    );

  return [
    {
      id: 'the script scan reads scripts (a pass must not mean zero)',
      ok: scriptBodies.length > 0,
      detail: `types: ${census} — ${jsBodies} .js file(s), ${
        scriptBodies.length - jsBodies
      } inline body(ies) scanned, ${externalScripts.length} script tag(s) with src`,
    },
    {
      id: 'no firebase in emitted script',
      ok: mentionFirebase.length === 0,
      detail:
        mentionFirebase.length === 0
          ? `${scriptBodies.length} script bodies scanned`
          : `found in ${mentionFirebase.map(({ where }) => where).join(', ')}`,
    },
    {
      id: 'no script tag loads from another origin',
      ok: foreignScripts.length === 0,
      detail:
        foreignScripts.length === 0
          ? `${externalScripts.length} <script src> tag(s), all same-origin`
          : foreignScripts
              .map(({ where, src }) => `${where} loads ${JSON.stringify(src)}`)
              .join(', '),
    },
    {
      id: 'every script src resolves to an emitted file',
      ok: unresolved.length === 0,
      detail:
        unresolved.length === 0
          ? `${externalScripts.length} <script src> tag(s), each resolved to an emitted file`
          : unresolved
              .map(({ where, src, target }) =>
                target === null
                  ? `${where} loads ${JSON.stringify(src)}, which is not a path under dist`
                  : `${where} loads ${JSON.stringify(src)}, and dist has no ${target}`,
              )
              .join(', '),
    },
  ];
}
