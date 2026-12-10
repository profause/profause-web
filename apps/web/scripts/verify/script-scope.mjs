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
import { join, relative } from 'node:path';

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
 * One pass over a page, two alternatives in document order: a `<script>` element, or an
 * HTML comment that runs to `-->` — or, unterminated, to the end of the document, as in
 * HTML. Alternating them is what makes comment stripping safe: an applied-first
 * `<!--[\s\S]*?-->` would truncate a script body from a `<!--` inside it, and a
 * scripts-first pass would read a quoted tag in prose (F51). `i`, because an uppercase
 * `<SCRIPT>` is the same element to a browser; quote-aware, because a quoted attribute
 * value may contain `>`.
 *
 * The third alternative is F54: a paired-only pattern matched nothing for an unclosed
 * `<script src="https://…gstatic…">`, so a script a browser fetches was invisible to every
 * id here. Its body is the rest of the document, which is what a browser does with it.
 */
const SCRIPT_OR_COMMENT =
  /<script\b((?:[^>"']|"[^"]*"|'[^']*')*)>([\s\S]*?)<\/script>|<!--[\s\S]*?(?:-->|$)|<script\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi;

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
  const SCRIPT_FILE = /\.(m?js)$/i;
  // `i` for the same reason: a page emitted as `X.HTML` is the same page to a server and
  // was outside every sweep that matched a lowercase suffix.
  const HTML_FILE = /\.html$/i;
  for (const file of emittedFiles.filter((name) => SCRIPT_FILE.test(name))) {
    const body = readFileSync(file, 'utf8');
    // An empty file is not a body the scan could have read, and counting it as one is how
    // a scan passes over nothing.
    if (isEmpty(body)) continue;
    scriptBodies.push({ where: relativeToDist(file), body });
  }

  for (const file of emittedFiles.filter((name) => HTML_FILE.test(name))) {
    const html = readFileSync(file, 'utf8');
    for (const match of html.matchAll(SCRIPT_OR_COMMENT)) {
      const [, attrs, closedBody, unclosedAttrs] = match;
      // A comment is not markup, whatever it quotes: a page that shows a CDN tag in prose
      // is not loading it. The alternatives come from one pass so that a `<!--` inside a
      // real script body stays script source rather than opening a comment.
      if (attrs === undefined && unclosedAttrs === undefined) continue;
      // A tag with no closer takes the rest of the document as its body, which is what a
      // browser does with it: its attributes are still read, and its body fails closed
      // because it is over-inclusive rather than invisible (F54).
      const body =
        attrs === undefined ? html.slice(match.index + match[0].length) : (closedBody ?? '');
      const attributes = parseAttrs(attrs ?? unclosedAttrs);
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

  // The origin of a `src` is the origin it **resolves to from the page that names it**, not
  // the shape of the string. Reading the spelling judged `../_astro/ok.js` foreign — a
  // relative path is same-origin by construction — and a pattern widened to accept it
  // would then bless `//cdn.example/x.js`, which is protocol-relative and is another
  // origin. So the rule resolves, and keeps the two clauses a resolver cannot express: an
  // empty `src` has no origin to judge (a browser reads it as the document URL), and `//`
  // is another origin whatever scheme the page used.
  const pageUrl = (page) => new URL(page, `${SITE_ORIGIN}/`);
  const isSameOrigin = (src, page) => {
    if (src.trim() === '') return false;
    if (src.startsWith('//')) return false;
    try {
      return new URL(src, pageUrl(page)).origin === SITE_ORIGIN;
    } catch {
      return false;
    }
  };
  const foreignScripts = externalScripts.filter(({ where, src }) => !isSameOrigin(src, where));

  // A different question from the origin rule: "is this loaded from somewhere else?" is
  // not "does this artefact contain it?". A same-origin `src="/_astro/missing.js"` is ours
  // and still loads nothing, and a remote URL is neither read by the `.js` sweep nor
  // present under `dist`. So every `<script src>` must resolve — relative to the page that
  // names it — to a file the build emitted.
  //
  // The detail names what it resolved to, because the obvious wording ("not a path under
  // dist") is false for `?q=1`: that resolves to the page itself, which *is* in `dist` and
  // is still not a script. Both facts have to be readable in the failure line.
  const distFile = new Set(emittedFiles.map(relativeToDist));
  const decodeSafely = (path) => {
    try {
      return decodeURIComponent(path);
    } catch {
      return path;
    }
  };
  const resolvedPath = (url) => url.pathname.replace(/^\/+/, '');
  const resolveScriptSrc = (src, page) => {
    if (src.trim() === '') {
      return { target: null, note: 'nothing: an empty reference loads the document itself' };
    }
    if (src.startsWith('//')) {
      return { target: null, note: 'another origin, stated protocol-relatively' };
    }
    let url;
    try {
      url = new URL(src, pageUrl(page));
    } catch {
      return { target: null, note: 'nothing this page can resolve' };
    }
    if (url.origin !== SITE_ORIGIN) return { target: null, note: `another origin (${url.origin})` };
    const target = resolvedPath(url);
    if (decodeSafely(target) === decodeSafely(resolvedPath(pageUrl(page)))) {
      return { target: null, note: `the page itself (${decodeSafely(target)})` };
    }
    return { target, note: decodeSafely(target) };
  };
  const inDist = (target) => distFile.has(target) || distFile.has(decodeSafely(target));
  const unresolved = externalScripts
    .map(({ where, src }) => ({ where, src, ...resolveScriptSrc(src, where) }))
    .filter(({ target }) => target === null || !inDist(target));

  return [
    {
      id: 'the script scan reads scripts (a pass must not mean zero)',
      ok: scriptBodies.length > 0,
      detail: `types: ${census} — sweep ${String(SCRIPT_FILE)} read ${jsBodies} file(s), ${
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
              .map(({ where, src, target, note }) =>
                target === null
                  ? `${where} loads ${JSON.stringify(src)}, which resolves to ${note}`
                  : `${where} loads ${JSON.stringify(src)}, and dist has no ${target}`,
              )
              .join(', '),
    },
  ];
}
