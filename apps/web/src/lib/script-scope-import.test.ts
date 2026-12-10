/**
 * The gate's script scope, pointed at temporary directories.
 *
 * This is the in-tree control for the half of the sweep the real build cannot exercise:
 * after P4R-01 the site emits no `.js` file at all, so nothing in `dist` proves the file
 * filter still matches, the empty-body skip still skips, or an `application/ld+json` body
 * is still exempt. A planted tree in `/tmp` is the only run that can.
 *
 * The module is imported, never copied, and the assertions name the gate's own ids: a copy
 * of the rule here would stay green over a gate that had stopped matching, which is the
 * shape this phase exists to remove.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { scriptScopeChecks } from '../../scripts/verify/script-scope.mjs';

const made: string[] = [];

/** A throwaway `dist` with exactly these files. */
function fixture(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'script-scope-'));
  made.push(dir);
  for (const [name, body] of Object.entries(files)) {
    const path = join(dir, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, body);
  }
  return dir;
}

const checks = (dir: string): Map<string, { ok: boolean; detail: string }> =>
  new Map(scriptScopeChecks(dir).map(({ id, ok, detail }) => [id, { ok, detail }]));

const page = (body: string): string =>
  `<!doctype html><html><head><meta charset="utf-8"><title>t</title></head><body>${body}</body></html>`;

afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('script scope', () => {
  it('fails `no firebase in emitted script` for a planted .js file, and passes without it', () => {
    const planted = checks(
      fixture({
        'index.html': page('<p>prose only</p>'),
        '_astro/probe.js': 'export const bundled = "firebase";\n',
      }),
    );
    expect(planted.get('no firebase in emitted script')?.ok).toBe(false);
    expect(planted.get('no firebase in emitted script')?.detail).toContain('_astro/probe.js');

    const clean = checks(
      fixture({
        'index.html': page('<p>prose that says Firebase in text</p>'),
        '_astro/probe.js': 'export const bundled = 1;\n',
      }),
    );
    expect(clean.get('no firebase in emitted script')?.ok).toBe(true);
  });

  it('sweeps .mjs and .JS files, not only .js', () => {
    for (const name of ['_astro/probe.mjs', '_astro/PROBE.JS']) {
      const planted = checks(
        fixture({ 'index.html': page('<p>prose only</p>'), [name]: 'x = "firebase";\n' }),
      );
      // In scope means the body was read, which is what the firebase id failing proves.
      expect(planted.get('no firebase in emitted script')?.ok, name).toBe(false);
      expect(planted.get('no firebase in emitted script')?.detail, name).toContain(name);
      expect(
        planted.get('the script scan reads scripts (a pass must not mean zero)')?.detail,
      ).toContain('sweep /\\.(m?js)$/i read 1 file(s)');
    }
  });

  it('does not count an empty .js file as a body read', () => {
    const empty = checks(
      fixture({ 'index.html': page('<p>no script here</p>'), '_astro/empty.js': '\n  \n' }),
    );
    expect(empty.get('the script scan reads scripts (a pass must not mean zero)')?.ok).toBe(false);
    expect(
      empty.get('the script scan reads scripts (a pass must not mean zero)')?.detail,
    ).toContain('sweep /\\.(m?js)$/i read 0 file(s), 0 inline body(ies) scanned');

    const withBody = checks(
      fixture({
        'index.html': page('<p>no script here</p>'),
        '_astro/body.js': 'export const a = 1;\n',
      }),
    );
    expect(withBody.get('the script scan reads scripts (a pass must not mean zero)')?.ok).toBe(
      true,
    );
  });

  it('fails the scan id over a directory with no script at all', () => {
    const nothing = checks(fixture({ 'index.html': page('<p>no script here</p>') }));
    expect(nothing.get('the script scan reads scripts (a pass must not mean zero)')?.ok).toBe(
      false,
    );
    expect(
      nothing.get('the script scan reads scripts (a pass must not mean zero)')?.detail,
    ).toContain('sweep /\\.(m?js)$/i read 0 file(s), 0 inline body(ies) scanned');
  });

  it('fails `no script tag loads from another origin` for a remote and a bare src', () => {
    for (const tag of [
      "<SCRIPT SRC='//www.gstatic.com/firebasejs/10/app.js'>",
      '<script src>',
      '<script src="https://www.gstatic.com/firebasejs/10/app.js">',
    ]) {
      const planted = checks(fixture({ 'index.html': page(`${tag}</script>`) }));
      expect(planted.get('no script tag loads from another origin')?.ok, tag).toBe(false);
      expect(planted.get('no script tag loads from another origin')?.detail, tag).toContain(
        'index.html loads',
      );
      // A script loaded from elsewhere is not a body: it must not be counted as one.
      expect(planted.get('the script scan reads scripts (a pass must not mean zero)')?.ok).toBe(
        false,
      );
      expect(
        planted.get('the script scan reads scripts (a pass must not mean zero)')?.detail,
      ).toContain('1 script tag(s) with src');
    }
  });

  it('fails `every script src resolves to an emitted file` for a same-origin src that dist does not contain', () => {
    const missing = checks(
      fixture({ 'index.html': page('<script src="/_astro/missing.js"></script>') }),
    );
    // Same origin, so the origin id stays silent and this one answers: a different question,
    // as the gate's own comment says.
    expect(missing.get('no script tag loads from another origin')?.ok).toBe(true);
    expect(missing.get('every script src resolves to an emitted file')?.ok).toBe(false);
    expect(missing.get('every script src resolves to an emitted file')?.detail).toContain(
      'dist has no _astro/missing.js',
    );
  });

  it('leaves a same-origin src that dist contains green, and reds one id when the file is gone', () => {
    // The green neighbour for the `src` family: a red case proves an id *can* fire, this
    // proves it fires for the reason the id names and not for "any src at all".
    const present = checks(
      fixture({
        'index.html': page('<script src="/_astro/probe-src.js"></script>'),
        '_astro/probe-src.js': 'export const sameOrigin = 1;\n',
      }),
    );
    for (const id of [
      'the script scan reads scripts (a pass must not mean zero)',
      'no firebase in emitted script',
      'no script tag loads from another origin',
      'every script src resolves to an emitted file',
    ]) {
      expect(present.get(id)?.ok, id).toBe(true);
    }

    const gone = checks(
      fixture({ 'index.html': page('<script src="/_astro/probe-src.js"></script>') }),
    );
    expect(gone.get('no script tag loads from another origin')?.ok).toBe(true);
    expect(gone.get('no firebase in emitted script')?.ok).toBe(true);
    expect(gone.get('every script src resolves to an emitted file')?.ok).toBe(false);
    expect(gone.get('every script src resolves to an emitted file')?.detail).toContain(
      'dist has no _astro/probe-src.js',
    );
  });

  it('treats a relative src as same-origin when it resolves to an emitted file', () => {
    // F52: the origin rule must resolve the reference against the page, not read its
    // spelling. Both ids are asserted because the old spelling test red the first and the
    // resolvability rule passed the same tag.
    const relative = checks(
      fixture({
        'blog/probe.html': page('<script src="../../_astro/ok.js"></script>'),
        '_astro/ok.js': 'export const sameOrigin = 1;\n',
      }),
    );
    expect(relative.get('no script tag loads from another origin')?.ok).toBe(true);
    expect(relative.get('every script src resolves to an emitted file')?.ok).toBe(true);
  });

  it('keeps a protocol-relative src red on both ids', () => {
    // The neighbour that a regex widened to accept relative paths would have blessed.
    const protocolRelative = checks(
      fixture({ 'index.html': page('<script src="//evil.example/x.js"></script>') }),
    );
    expect(protocolRelative.get('no script tag loads from another origin')?.ok).toBe(false);
    expect(protocolRelative.get('every script src resolves to an emitted file')?.ok).toBe(false);
  });

  it('names the page itself when a src resolves to it', () => {
    const query = checks(fixture({ 'blog/probe2.html': page('<script src="?q=1"></script>') }));
    // Same origin, so the origin id stays silent; a page is not a script, and the detail
    // must name what it resolved to rather than call the file absent.
    expect(query.get('no script tag loads from another origin')?.ok).toBe(true);
    expect(query.get('every script src resolves to an emitted file')?.ok).toBe(false);
    expect(query.get('every script src resolves to an emitted file')?.detail).toContain(
      'which resolves to the page itself (blog/probe2.html)',
    );
  });

  it('sweeps a page emitted with an uppercase .HTML suffix', () => {
    // F53: the page sweep matched a lowercase suffix, so this file was outside every
    // script check — invisible to both the firebase id and the census.
    const planted = checks(
      fixture({ 'PROBE.HTML': page('<script>window.x = "firebase";</script>') }),
    );
    expect(planted.get('no firebase in emitted script')?.ok).toBe(false);
    expect(planted.get('no firebase in emitted script')?.detail).toContain('PROBE.HTML');
    const census = planted.get('the script scan reads scripts (a pass must not mean zero)');
    expect(census?.detail).toContain('untyped 1');
    expect(census?.detail).toContain('1 inline body(ies) scanned');
  });

  it('leaves a legitimate module body green beside a planted sdk body', () => {
    const mixed = checks(
      fixture({
        'index.html': page(
          '<script type="module">document.documentElement.dataset.x = "1";</script>' +
            '<script type="module">window.sdk = "firebase";</script>',
        ),
      }),
    );
    expect(mixed.get('no firebase in emitted script')?.ok).toBe(false);
    expect(mixed.get('no firebase in emitted script')?.detail).toContain(
      'index.html (inline script)',
    );
    expect(
      mixed.get('the script scan reads scripts (a pass must not mean zero)')?.detail,
    ).toContain('module 2 — sweep /\\.(m?js)$/i read 0 file(s), 2 inline body(ies) scanned');
  });

  it('runs an unterminated script to the end of the document (F54)', () => {
    // An unclosed script swallows the document, so its attributes must still be read and its
    // body must still reach the string id — requiring `</script>` hid both.
    const unclosed = checks(
      fixture({
        'index.html': page('<script src="https://www.gstatic.com/firebasejs/10/app.js">'),
      }),
    );
    expect(unclosed.get('no script tag loads from another origin')?.ok).toBe(false);
    expect(unclosed.get('no script tag loads from another origin')?.detail).toContain(
      'index.html loads "https://www.gstatic.com/firebasejs/10/app.js"',
    );
    expect(unclosed.get('every script src resolves to an emitted file')?.ok).toBe(false);
    expect(
      unclosed.get('the script scan reads scripts (a pass must not mean zero)')?.detail,
    ).toContain('1 script tag(s) with src');

    // The same form inline: an unterminated body naming the sdk still reds the string id.
    const unclosedBody = checks(fixture({ 'index.html': page('<script>window.sdk = "firebase"') }));
    expect(unclosedBody.get('no firebase in emitted script')?.ok).toBe(false);
    expect(unclosedBody.get('no firebase in emitted script')?.detail).toContain(
      'index.html (inline script)',
    );
  });

  it('keeps every closed-tag verdict, so the unclosed fix is not a defect in closed ones', () => {
    const closed = (body: string) =>
      checks(
        fixture({
          'index.html': page(body),
          '_astro/ok.js': 'export const ok = 1;\n',
        }),
      );

    const cdn = closed('<script src="https://www.gstatic.com/firebasejs/10/app.js"></script>');
    expect(cdn.get('no script tag loads from another origin')?.ok).toBe(false);
    expect(cdn.get('every script src resolves to an emitted file')?.ok).toBe(false);
    expect(cdn.get('no firebase in emitted script')?.ok).toBe(true);

    const own = closed('<script src="/_astro/ok.js"></script>');
    expect(own.get('no script tag loads from another origin')?.ok).toBe(true);
    expect(own.get('every script src resolves to an emitted file')?.ok).toBe(true);

    const sdk = closed('<script>window.sdk = "firebase";</script>');
    expect(sdk.get('no firebase in emitted script')?.ok).toBe(false);
    expect(sdk.get('no script tag loads from another origin')?.ok).toBe(true);

    const prose = closed('<script type="application/ld+json">{"text":"Firebase"}</script>');
    expect(prose.get('no firebase in emitted script')?.ok).toBe(true);
    expect(
      prose.get('the script scan reads scripts (a pass must not mean zero)')?.detail,
    ).toContain('exempt ld+json 1');

    // A `<script` inside a body is not another tag, and a longer body is not truncated.
    const nested = closed('<script>const t = "<script>"; document.body.dataset.t = t;</script>');
    expect(
      nested.get('the script scan reads scripts (a pass must not mean zero)')?.detail,
    ).toContain('untyped 1 —');
  });

  it('exempts prose-in-a-script-tag by attribute, in any case and quoting, and nothing else', () => {
    const exempt = checks(
      fixture({
        'index.html': page(
          '<script TYPE="application/ld+json">{"note":"Firebase"}</script>' +
            "<script type='application/ld+json'>{'note':'Firebase'}</script>" +
            '<script type=application/ld+json>{"note":"Firebase"}</script>',
        ),
      }),
    );
    expect(exempt.get('no firebase in emitted script')?.ok).toBe(true);
    expect(
      exempt.get('the script scan reads scripts (a pass must not mean zero)')?.detail,
    ).toContain('exempt ld+json 3');

    // `data-type` is not `type`: this body is executable and must be scanned.
    const executable = checks(
      fixture({
        'index.html': page('<script data-type="application/ld+json">window.x="firebase"</script>'),
      }),
    );
    expect(executable.get('no firebase in emitted script')?.ok).toBe(false);
    expect(
      executable.get('the script scan reads scripts (a pass must not mean zero)')?.detail,
    ).toContain('untyped 1');
  });

  it('ignores a script a page only carries inside an HTML comment, and still reds it outside one', () => {
    // F51: a page that *quotes* an integration - a CDN tag shown in prose, a snippet in a
    // tutorial - reds two ids through no fault of its own, because a comment is bytes a
    // browser never parses. Fail-closed, so no batch blocker, but a gate that cries wolf is
    // how a real red later gets waved through.
    const commented = checks(
      fixture({
        'index.html': page(
          '<!-- <script src="https://www.gstatic.com/firebasejs/10/app.js"></script> -->',
        ),
      }),
    );
    expect(commented.get('no script tag loads from another origin')?.ok).toBe(true);
    expect(commented.get('every script src resolves to an emitted file')?.ok).toBe(true);
    // The witness that the tag was skipped rather than merely silent: the census counts
    // tags, so a comment left in scope would print `1 script tag(s) with src`.
    expect(
      commented.get('the script scan reads scripts (a pass must not mean zero)')?.detail,
    ).toContain('0 script tag(s) with src');

    // A commented-out body is not a body either: an executable script beside it keeps the
    // scan non-vacuous while the quoted `firebase` stays unread.
    const commentedBody = checks(
      fixture({
        'index.html': page(
          '<!-- <script>window.sdk = "firebase";</script> -->' +
            '<script type="module">export const real = 1;</script>',
        ),
      }),
    );
    expect(commentedBody.get('no firebase in emitted script')?.ok).toBe(true);
    expect(
      commentedBody.get('the script scan reads scripts (a pass must not mean zero)')?.detail,
    ).toContain('module 1 — sweep /\\.(m?js)$/i read 0 file(s), 1 inline body(ies) scanned');

    // The neighbour that a comment-stripper must not bless: the same tag, unquoted.
    const uncommented = checks(
      fixture({
        'index.html': page('<script src="https://www.gstatic.com/firebasejs/10/app.js"></script>'),
      }),
    );
    expect(uncommented.get('no script tag loads from another origin')?.ok).toBe(false);
    expect(uncommented.get('no script tag loads from another origin')?.detail).toContain(
      'index.html loads',
    );
    expect(uncommented.get('every script src resolves to an emitted file')?.ok).toBe(false);
  });
});
