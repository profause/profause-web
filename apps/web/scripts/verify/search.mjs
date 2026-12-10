/**
 * Search verification (P3-06) — the combobox, in a real browser, against the built site.
 *
 * Usage: node apps/web/scripts/verify/search.mjs [baseUrl]
 *
 * Why this is its own script rather than part of `keyboard.mjs`: what it proves is a
 * contract, not a route. The page is a shell, so every assertion that matters is about
 * what the island does after a keystroke — three states that must stay distinct, an
 * active option that Enter follows, a list that Escape closes without eating the query,
 * and an index fetched exactly once on this page and nowhere else. A route that returns
 * 200 and a page with a 0-serious axe result both stay green if the island never runs,
 * which is the failure this file exists to catch.
 *
 * It also re-runs axe with the listbox **open**: the standard sweep sees `/search` in its
 * empty state, where the risky markup (options, `aria-activedescendant`, the live region)
 * is not in the DOM yet.
 *
 * Requires `playwright` and `@axe-core/playwright`, exact-pinned `devDependencies` of
 * `apps/web`; the browser comes from `npx playwright install chromium` (README,
 * "Browser checks").
 */
/* global MutationObserver, document, fetch, getComputedStyle, window */
import { registerHooks } from 'node:module';
import { AxeBuilder } from '@axe-core/playwright';
import { chromium } from 'playwright';
import { navigate } from './navigate.mjs';

/**
 * The two modules the page itself runs, loaded from source so this script can compare the
 * announcement with the function that produced it instead of with a hardcoded number.
 *
 * Node strips the types by itself; what it will not do is resolve `./fold` inside
 * `search.ts`, because type stripping does not add extensions. The hook fills that in and
 * changes nothing else. Loaded from `src/`, not from `dist/`: the built chunks are bundled
 * and export nothing.
 *
 * The cost, stated because it is accepted deliberately rather than overlooked: this harness
 * depends on Node stripping `src/` TypeScript, so a syntax Node cannot erase — an `enum`, a
 * `namespace`, a decorator — breaks `search.mjs` while `astro build` stays green. Nothing
 * in these modules uses one today; if one appears, the fix is a build step for the check,
 * not a hardcoded count (F40).
 */
registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context);
    } catch (error) {
      if (specifier.startsWith('.') && !/\.[cm]?[jt]s$/.test(specifier)) {
        // The retry runs for every relative extensionless specifier, so a genuine failure
        // would otherwise surface as a message about a `.ts` that never existed and the
        // original would be gone (F40). Measured: passing `cause` through the retry's
        // context changes nothing — node builds its own error — while rethrowing the first
        // error names the specifier that was actually asked for (`Cannot find module
        // './nope'` rather than `'./nope.ts'`).
        try {
          return next(`${specifier}.ts`, context);
        } catch {
          throw error;
        }
      }
      throw error;
    }
  },
});

const { searchIndex } = await import('../../src/lib/content/search.ts');
const { resultCountLabel } = await import('../../src/lib/search-label.ts');
const { matchedTerms } = await import('../../src/lib/search-terms.ts');

const baseUrl = process.argv[2] ?? 'http://127.0.0.1:5050';
const INDEX_PATH = '/search-index.json';

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ` — ${detail}`}`);
}

const INPUT = '[data-search-input]';
const LIST = '[data-search-list]';
const STATUS = '[data-search-status]';

/** WCAG 2.x asks 3:1 for the state of a UI component (1.4.11) and for a boundary that
 *  carries meaning. Both cues below are held to it rather than to "differs". */
const MIN_CUE_CONTRAST = 3;

/**
 * Relative-luminance contrast between two computed colours. `null` when either side is not
 * an opaque `rgb()`/`rgba()` colour: a transparent border is not a boundary, and reading
 * `rgba(0, 0, 0, 0)` as black would score 21:1 for a rule that paints nothing — which is
 * exactly the control the cue row has to fail, so the alpha is parsed rather than ignored.
 */
function contrastRatio(foreground, background) {
  const parse = (colour) => {
    const match = /^rgba?\(([^)]+)\)$/.exec(String(colour).trim());
    if (match === null) return null;
    const parts = match[1].split(',').map((part) => Number.parseFloat(part));
    if (parts.length < 3 || parts.some((part) => Number.isNaN(part))) return null;
    const [r, g, b, alpha = 1] = parts;
    if (alpha === 0) return null;
    return [r, g, b];
  };
  const luminance = (rgb) => {
    const [r, g, b] = rgb.map((channel) => {
      const value = channel / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const first = parse(foreground);
  const second = parse(background);
  if (first === null || second === null) return null;
  const [lighter, darker] = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * The cues as the browser paints them: the active row's left border against both the
 * list's own background and its own tint, and every chip's border against the row it sits
 * in. Read from `getComputedStyle` and not from the stylesheet, because the defect these
 * replace (F41) was a rule that never applied while every attribute stayed right.
 */
const readCues = (target) =>
  target.evaluate(
    ([listSelector, chipSelector]) => {
      const style = (element) => getComputedStyle(element);
      // The surface a chip is actually drawn on: a row's own background is transparent
      // until it is active, so a ratio measured against `rgba(0, 0, 0, 0)` is not a ratio at
      // all — the first opaque background at or above the element is the real one.
      const paintedBackground = (element) => {
        for (let node = element; node !== null; node = node.parentElement) {
          const colour = style(node).backgroundColor;
          const match = /^rgba?\(([^)]+)\)$/.exec(colour);
          if (match === null) continue;
          const parts = match[1].split(',').map((part) => Number.parseFloat(part));
          if ((parts[3] ?? 1) > 0) return colour;
        }
        // Unreachable while `html` carries `--app-canvas`, and deliberately not a colour:
        // inventing one would measure the chip against a surface the page may not have.
        return 'rgba(0, 0, 0, 0)';
      };
      const list = document.querySelector(listSelector);
      const options = [...document.querySelectorAll(`${listSelector} [role="option"]`)];
      const active = options.find((option) => option.getAttribute('aria-selected') === 'true');
      return {
        listBackground: style(list).backgroundColor,
        displays: [...new Set(options.map((option) => style(option).display))],
        active:
          active === undefined
            ? null
            : {
                colour: style(active).borderLeftColor,
                width: style(active).borderLeftWidth,
                // F55: read the surface the browser actually paints, like the chips do. The
                // row's own `backgroundColor` is transparent until it is active, so a row
                // whose tint has been removed measured its cue against nothing and reported
                // 0.00:1 for a cue that is 6.70:1 on the list behind it.
                background: paintedBackground(active),
              },
        chips: options.flatMap((option) =>
          [...option.querySelectorAll(chipSelector)].map((chip) => ({
            text: (chip.textContent ?? '').trim(),
            active: option.getAttribute('aria-selected') === 'true',
            rowBackground: paintedBackground(option),
            borderColour: style(chip).borderTopColor,
            borderWidth: style(chip).borderTopWidth,
            background: style(chip).backgroundColor,
          })),
        ),
      };
    },
    [LIST, '.search__term'],
  );

/** F42: the row that says which option Enter opens must be visible, not merely different. */
/** The alpha a computed colour carries: `rgb()` is opaque, `rgba()` says so itself. */
function alphaOf(colour) {
  const match = /^rgba\(([^)]+)\)$/i.exec(String(colour).trim());
  if (match === null) return 1;
  const parts = match[1].split(',').map((part) => Number.parseFloat(part));
  return Number.isNaN(parts[3]) ? 1 : (parts[3] ?? 1);
}

function checkCue(scheme, cues) {
  const onCanvas =
    cues.active === null ? null : contrastRatio(cues.active.colour, cues.listBackground);
  // F55: the tint is a *second surface* only when the browser paints a different colour
  // there. Skip it when it resolves to the list's own background — that is not a second
  // measurement, it is the same one twice, and taking the minimum of it and itself is how a
  // removed tint turned a 6.70:1 cue into 0.00:1. `alpha === 0` stays out of the minimum for
  // the reason `contrastRatio` returns `null` for it, and a mid-alpha tint is measured and
  // named as such rather than silently read as opaque.
  const tint = cues.active?.background ?? null;
  const tintAlpha = tint === null ? 1 : alphaOf(tint);
  const tintIsSurface = tint !== null && tintAlpha > 0 && tint !== cues.listBackground;
  const onTint =
    tintIsSurface && cues.active !== null ? contrastRatio(cues.active.colour, tint) : null;
  const surfaces = [onCanvas, onTint].filter((value) => value !== null);
  const ratio = surfaces.length === 0 ? 0 : Math.min(...surfaces);
  const tintNote = !tintIsSurface
    ? 'no tint: the list’s own background'
    : tintAlpha !== 1
      ? `tint ${String(tint)} α ${tintAlpha}, measured as painted`
      : `tint ${(onTint ?? 0).toFixed(2)}`;
  check(
    `the selection cue reaches ${MIN_CUE_CONTRAST}:1 in ${scheme}`,
    cues.active !== null && Number.parseFloat(cues.active.width) >= 2 && ratio >= MIN_CUE_CONTRAST,
    `border-left ${String(cues.active?.width)} ${String(cues.active?.colour)} · ${ratio.toFixed(2)}:1 (canvas ${(onCanvas ?? 0).toFixed(2)}, ${tintNote})`,
  );
}

/** F43: the chip's pill must stay a pill on the active row, where fill and row are one. */
function checkChipBoundary(scheme, cues) {
  const measured = cues.chips.map((chip) => ({
    text: chip.text,
    active: chip.active,
    width: Number.parseFloat(chip.borderWidth),
    ratio: contrastRatio(chip.borderColour, chip.rowBackground),
  }));
  const onActiveRow = measured.filter((item) => item.active).length;
  const ratios = measured.map((item) => item.ratio ?? 0);
  const weakest = ratios.length === 0 ? 0 : Math.min(...ratios);
  check(
    `the chip boundary reaches ${MIN_CUE_CONTRAST}:1 in ${scheme}`,
    // At least one chip must sit on the active row: that is the state F43 was measured in
    // (fill and row are the same tint, 1.00:1), and a row that only ever measured idle rows
    // would pass without exercising it.
    measured.length > 0 &&
      onActiveRow > 0 &&
      measured.every(
        (item) => item.width >= 1 && item.ratio !== null && item.ratio >= MIN_CUE_CONTRAST,
      ),
    `${measured.length} chip(s), ${onActiveRow} on the active row, weakest ${weakest.toFixed(2)}:1 · ${
      cues.chips[0] === undefined
        ? 'no chips'
        : `${cues.chips[0].text} ${cues.chips[0].borderWidth} ${cues.chips[0].borderColour} on ${cues.chips[0].rowBackground}`
    }`,
  );
}

const indexResponse = await fetch(`${baseUrl}${INDEX_PATH}`);
const index = indexResponse.ok ? await indexResponse.json() : null;
check(
  'the index is served as JSON',
  index !== null && Array.isArray(index.documents) && index.documents.length > 0,
  index === null
    ? `${INDEX_PATH} answered ${indexResponse.status}`
    : `${index.documents.length} documents`,
);

// A missing index is not something to measure around: every check below would fail on a
// wait timeout instead of naming the cause, and a timeout in a harness reads as a flaky
// page. Stop here with the reason, before a browser is even launched.
if (index === null) {
  console.log(`\nstopping: the combobox cannot be measured without ${INDEX_PATH}`);
  process.exit(1);
}

const browser = await chromium.launch();
const context = await browser.newContext({ colorScheme: 'light' });
const page = await context.newPage();

/** Every response for the index, so "once, and only here" is counted rather than assumed. */
const indexResponses = [];
page.on('response', (response) => {
  if (new URL(response.url()).pathname === INDEX_PATH) {
    indexResponses.push(response.status());
  }
});

const nav = await navigate(page, `${baseUrl}/search`, { label: 'light /search' });
if (!nav.ok) {
  await browser.close();
  process.exit(1);
}

// 1. The contract's structure, before anything is typed.
{
  const structure = await page.evaluate(() => {
    const input = document.querySelector('[data-search-input]');
    const list = document.querySelector('[data-search-list]');
    return {
      role: input?.getAttribute('role'),
      expanded: input?.getAttribute('aria-expanded'),
      controls: input?.getAttribute('aria-controls'),
      listId: list?.id,
      listRole: list?.getAttribute('role'),
      live: document.querySelector('[data-search-status]')?.getAttribute('aria-live'),
      statusRole: document.querySelector('[data-search-status]')?.getAttribute('role'),
      labelled: document.querySelector('label[for="site-search"]') !== null,
    };
  });
  check(
    'the input is a combobox with aria-expanded and aria-controls',
    structure.role === 'combobox' &&
      structure.expanded === 'false' &&
      structure.controls !== null &&
      structure.controls === structure.listId,
    `role=${String(structure.role)} expanded=${String(structure.expanded)} controls=${String(structure.controls)}`,
  );
  check(
    'the list it controls is a listbox',
    structure.listRole === 'listbox',
    `role=${String(structure.listRole)}`,
  );
  check(
    'the result count is announced by one polite live region',
    structure.live === 'polite' && structure.statusRole === 'status',
    `aria-live=${String(structure.live)} role=${String(structure.statusRole)}`,
  );
  check('the input has a label', structure.labelled === true);
}

// 2. Tab reaches the input from the top of the document.
{
  let tabs = 0;
  let reached = false;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    await page.keyboard.press('Tab');
    tabs += 1;
    reached = await page.evaluate(
      (selector) => document.activeElement?.matches(selector) === true,
      INPUT,
    );
    if (reached) break;
  }
  check('Tab reaches the search input', reached, `${tabs} tab stop(s) from the top`);
}

// 3. The empty state renders nothing at all.
{
  const empty = await page.evaluate(
    ([inputSelector, listSelector, statusSelector]) => {
      const input = document.querySelector(inputSelector);
      const list = document.querySelector(listSelector);
      const status = document.querySelector(statusSelector);
      return {
        hidden: list.hidden,
        options: list.querySelectorAll('[role="option"]').length,
        children: list.children.length,
        text: (status.textContent ?? '').trim(),
        expanded: input.getAttribute('aria-expanded'),
      };
    },
    [INPUT, LIST, STATUS],
  );
  check(
    'an empty query renders nothing: no list, no options, no message',
    empty.hidden === true && empty.children === 0 && empty.options === 0 && empty.text === '',
    `hidden=${empty.hidden} options=${empty.options} text="${empty.text}"`,
  );
  check(
    'an empty query leaves the combobox collapsed',
    empty.expanded === 'false',
    `aria-expanded=${String(empty.expanded)}`,
  );
}

// 4. A query with matches.
const query = 'astro';
await page.fill(INPUT, query);
await page.waitForFunction(
  (selector) => document.querySelectorAll(`${selector} [role="option"]`).length > 0,
  LIST,
  { timeout: 5000 },
);
{
  const rendered = await page.evaluate(
    ([inputSelector, listSelector]) => {
      const options = [...document.querySelectorAll(`${listSelector} [role="option"]`)];
      return {
        count: options.length,
        expanded: document.querySelector(inputSelector).getAttribute('aria-expanded'),
        hrefs: options.map((option) => option.getAttribute('href')),
        allHaveText: options.every(
          (option) =>
            (option.querySelector('.search__title')?.textContent ?? '').trim() !== '' &&
            (option.querySelector('.search__summary')?.textContent ?? '').trim() !== '' &&
            ['Article', 'Project'].includes(
              (option.querySelector('.search__kind')?.textContent ?? '').trim(),
            ),
        ),
        activedescendant: document
          .querySelector(inputSelector)
          .getAttribute('aria-activedescendant'),
      };
    },
    [INPUT, LIST],
  );
  check(
    'a query with matches renders options carrying title, summary and kind',
    rendered.count > 0 && rendered.allHaveText,
    `${rendered.count} option(s) for "${query}"`,
  );
  check(
    'the list opens and no option is active before the arrow keys move',
    rendered.expanded === 'true' && rendered.activedescendant === null,
    `aria-expanded=${String(rendered.expanded)} activedescendant=${String(rendered.activedescendant)}`,
  );
  const fromIndex = new Set((index?.documents ?? []).map((document) => document.href));
  check(
    "each option's href comes from the index",
    rendered.hrefs.length > 0 && rendered.hrefs.every((href) => fromIndex.has(href)),
    rendered.hrefs.slice(0, 3).join(', '),
  );

  // The announcement is compared with the module's own answer: `total` from the same
  // `searchIndex` call the island makes, `shown` from what the island actually rendered,
  // and the expected string from the same `resultCountLabel` it imports. A row that read
  // a hardcoded count would stay green if the island announced `results.length - 1`; the
  // control for this row is exactly that mutation.
  //
  // On today's five documents the limit never binds, so this row covers the non-binding
  // case only. The binding case is held by `src/lib/search-label.test.ts`, where it can be
  // reached — a browser row for it could only pass vacuously.
  //
  // The wait is not slack: the announcement is debounced on purpose, so a read taken the
  // instant the options appear sees an empty region. It waits for a *number*, not for any
  // text: waiting for "some text" made the check pass on a placeholder and fail for the
  // wrong reason, which the empty-state control showed.
  const moduleAnswer = searchIndex(index, query);
  const expected = resultCountLabel(moduleAnswer.total, rendered.count);
  await page.waitForFunction(
    (selector) => /\d/.test(document.querySelector(selector).textContent ?? ''),
    STATUS,
    { timeout: 5000 },
  );
  const announced = await page.evaluate(
    (selector) => (document.querySelector(selector).textContent ?? '').trim(),
    STATUS,
  );
  check(
    'the announced count is the label for the index total',
    announced === expected,
    `"${announced}" vs "${expected}" (total ${moduleAnswer.total}, shown ${rendered.count})`,
  );
}

// 5. The index is fetched once, on this page.
check(
  'the index is fetched exactly once on /search',
  indexResponses.length === 1 && indexResponses[0] === 200,
  `${indexResponses.length} request(s): ${indexResponses.join(', ') || 'none'}`,
);

// 6. ArrowDown marks the first option; Enter follows its href.
let firstHref = null;
{
  await page.keyboard.press('ArrowDown');
  const active = await page.evaluate((inputSelector) => {
    const input = document.querySelector(inputSelector);
    const id = input.getAttribute('aria-activedescendant');
    const option = id === null ? null : document.getElementById(id);
    return {
      id,
      selected: option?.getAttribute('aria-selected'),
      href: option?.getAttribute('href'),
      role: option?.getAttribute('role'),
    };
  }, INPUT);
  firstHref = active.href;
  check(
    'ArrowDown marks the first option as the active one',
    active.role === 'option' && active.selected === 'true' && typeof firstHref === 'string',
    `activedescendant=${String(active.id)} href=${String(active.href)}`,
  );

  // An active row the reader cannot see is a combobox where Enter opens something
  // unknown (F41), and an active row that merely *differs* is not enough: the tint this
  // branch first shipped measured 1.15:1 light and 1.20:1 dark against the list's own
  // background, and the row that asserted "differs from the others" passed at 1.15:1 (F42).
  // So the row computes the ratio, in both schemes, from what the browser painted.
  const lightCues = await readCues(page);
  check(
    'the option rows are laid out as rows, not as inline text',
    lightCues.displays.length === 1 && lightCues.displays[0] === 'grid',
    `display: ${lightCues.displays.join(' ')}`,
  );
  checkCue('light', lightCues);

  // The `:global()` rules are bounded to `.search__list`, so the bound is asserted rather
  // than described: a stray element with the same class, outside the component, must not
  // inherit the grid, the padding or the pill. Unbounded, this probe measured `display:
  // grid` with the row padding.
  const stray = await page.evaluate(() => {
    const element = document.createElement('a');
    element.className = 'search__option';
    element.textContent = 'stray';
    document.body.append(element);
    const style = getComputedStyle(element);
    const measured = { display: style.display, padding: style.padding };
    element.remove();
    return measured;
  });
  check(
    'the island classes are bounded to the list, not global to the page',
    stray.display !== 'grid' && stray.padding === '0px',
    `a stray .search__option measures display: ${stray.display}, padding: ${stray.padding}`,
  );

  // F56: the probe above reaches one class of seven, so seven unbounded rules would leave it
  // green. The row below reads the emitted selectors themselves, from CSSOM — not from the
  // `<style>` text, which serialises `[aria-selected=true]` without quotes where the CSSOM
  // carries `[aria-selected="true"]`, so a text pattern written for one spelling matches
  // nothing on the other. Grouping rules are recursed into: `@media`/`@supports`/`@layer`
  // carry no `selectorText`, and `global.css` already has two per-scheme blocks — skipping
  // them drops the count the first time a colour moves inside one.
  const islandSelectors = await page.evaluate(() => {
    // The seven classes the island and only the island uses; `.search__list` is the scope
    // ancestor, not one of them.
    const ISLAND_ONLY = [
      'search__option',
      'search__kind',
      'search__title',
      'search__summary',
      'search__terms',
      'search__term',
      'search__terms-label',
    ];
    // Anchored at the start of each comma-split selector: `includes('.search__list')` also
    // accepts `.search__option .search__list`, and `includes('data-astro-cid')` alone accepts
    // a scoped-but-unbounded rule, which is the F41 shape that never matches a script node.
    const BOUNDED = /^\.search__list\[data-astro-cid-[a-z0-9]+\]/i;
    const NAMED = new RegExp(`(^|[^\\w-])\\.(?:${ISLAND_ONLY.join('|')})(?![\\w-])`);

    const rules = [];
    const walk = (list) => {
      for (const rule of list) {
        if (typeof rule.selectorText === 'string') {
          rules.push(rule.selectorText);
        } else if (rule.cssRules !== undefined) {
          walk(rule.cssRules);
        }
      }
    };
    for (const sheet of document.styleSheets) {
      try {
        if (sheet.cssRules !== null) walk(sheet.cssRules);
      } catch {
        // A cross-origin sheet is not this page's CSS; the built page has none.
      }
    }
    const selectors = rules.flatMap((text) => text.split(',').map((part) => part.trim()));
    const named = selectors.filter((selector) => NAMED.test(selector));
    const unbounded = named.filter((selector) => !BOUNDED.test(selector));
    return { total: selectors.length, named, unbounded };
  });
  check(
    'every selector naming an island class is bounded to the list (8 named, 8 bounded)',
    // Both halves: the count catches a deleted rule — "every named rule is bounded" stays
    // green at `7 named, unbounded: 0` when the `.search__terms` block goes away.
    islandSelectors.named.length === 8 && islandSelectors.unbounded.length === 0,
    `${islandSelectors.named.length} named, unbounded: ${islandSelectors.unbounded.length} · ${islandSelectors.named.map((selector) => (islandSelectors.unbounded.includes(selector) ? `UNBOUNDED ${selector}` : selector)).join(' | ')}`,
  );

  if (typeof firstHref === 'string') {
    await Promise.all([
      // Caught, not awaited on its own: a served URL that differs from the option's
      // `href` — a trailing slash is enough — rejects here when the timeout expires, and
      // before this guard the rejection threw out of the script: the checks after it never
      // ran and the run exited 1 with no FAIL line at all (F32). The assertion below
      // decides, and its detail line carries the URL the page actually landed on.
      page.waitForURL((url) => url.pathname === firstHref, { timeout: 10_000 }).catch(() => {}),
      page.keyboard.press('Enter'),
    ]);
    check(
      'Enter opens the active option',
      new URL(page.url()).pathname === firstHref,
      `${firstHref} → ${new URL(page.url()).pathname}`,
    );
  } else {
    check('Enter opens the active option', false, 'no active option to follow');
  }
}

// 7. Escape closes the list and keeps the query.
{
  const back = await navigate(page, `${baseUrl}/search`, { label: 'light /search (second visit)' });
  if (!back.ok) {
    check('Escape closes the list and keeps the query', false, '/search did not load again');
  } else {
    await page.fill(INPUT, query);
    await page.waitForFunction(
      (selector) => document.querySelectorAll(`${selector} [role="option"]`).length > 0,
      LIST,
      { timeout: 5000 },
    );
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Escape');
    const afterEscape = await page.evaluate(
      ([inputSelector, listSelector]) => {
        const input = document.querySelector(inputSelector);
        const list = document.querySelector(listSelector);
        return {
          hidden: list.hidden,
          expanded: input.getAttribute('aria-expanded'),
          value: input.value,
          activedescendant: input.getAttribute('aria-activedescendant'),
        };
      },
      [INPUT, LIST],
    );
    check(
      'Escape closes the list and keeps the query',
      afterEscape.hidden === true &&
        afterEscape.expanded === 'false' &&
        afterEscape.value === query &&
        afterEscape.activedescendant === null,
      `hidden=${afterEscape.hidden} expanded=${String(afterEscape.expanded)} value="${afterEscape.value}"`,
    );
  }
}

// 8. A query with no matches shows the message, not an empty list.
{
  const noMatch = 'zzzznothingmatchesthis';
  await page.fill(INPUT, noMatch);
  await page.waitForFunction(
    (selector) => (document.querySelector(selector).textContent ?? '').trim() !== '',
    STATUS,
    { timeout: 5000 },
  );
  const state = await page.evaluate(
    ([inputSelector, listSelector, statusSelector]) => {
      const list = document.querySelector(listSelector);
      return {
        text: (document.querySelector(statusSelector).textContent ?? '').trim(),
        hidden: list.hidden,
        options: list.querySelectorAll('[role="option"]').length,
        expanded: document.querySelector(inputSelector).getAttribute('aria-expanded'),
      };
    },
    [INPUT, LIST, STATUS],
  );
  check(
    'a query with no matches shows a message naming the query',
    state.text.includes('No pages match') && state.text.includes(noMatch),
    `"${state.text}"`,
  );
  check(
    'a query with no matches renders no options and keeps the list closed',
    state.options === 0 && state.hidden === true && state.expanded === 'false',
    `options=${state.options} hidden=${state.hidden}`,
  );

  // And the empty state is reachable again: clearing the field clears the message.
  await page.fill(INPUT, '');
  await page.waitForFunction(
    (selector) => (document.querySelector(selector).textContent ?? '').trim() === '',
    STATUS,
    { timeout: 5000 },
  );
  const cleared = await page.evaluate(
    ([listSelector, statusSelector]) => ({
      text: (document.querySelector(statusSelector).textContent ?? '').trim(),
      options: document.querySelector(listSelector).querySelectorAll('[role="option"]').length,
    }),
    [LIST, STATUS],
  );
  check(
    'clearing the field returns to the empty state',
    cleared.text === '' && cleared.options === 0,
    `text="${cleared.text}" options=${cleared.options}`,
  );
}

// 9. A term the query matched is shown on the row, because the match may be nowhere else
// in it (F38): `rss` returns two documents whose title and summary do not contain it.
{
  const termQuery = 'rss';
  await page.fill(INPUT, termQuery);
  await page.waitForFunction(
    (selector) => document.querySelectorAll(`${selector} [role="option"]`).length > 0,
    LIST,
    { timeout: 5000 },
  );

  const rows = await page.evaluate(
    ([listSelector]) =>
      [...document.querySelectorAll(`${listSelector} [role="option"]`)].map((option) => ({
        href: option.getAttribute('href'),
        title: (option.querySelector('.search__title')?.textContent ?? '').trim(),
        summary: (option.querySelector('.search__summary')?.textContent ?? '').trim(),
        chips: [...option.querySelectorAll('.search__term')].map((chip) => ({
          text: (chip.textContent ?? '').trim(),
          background: getComputedStyle(chip).backgroundColor,
        })),
      })),
    [LIST],
  );

  const documents = new Map((index?.documents ?? []).map((document) => [document.href, document]));
  const chipped = rows.filter((row) => row.chips.length > 0);
  check(
    'a term the query matched is shown on the row',
    chipped.length > 0,
    `${chipped.length} of ${rows.length} row(s) carry a chip: ${chipped.map((row) => row.chips.map((chip) => chip.text).join('+')).join(', ') || 'none'}`,
  );

  // F44: the count, not the presence. `chipped.length > 0` was right about the empty list
  // and blind to a chip missing from one row — chips on row 0 only still left it green at
  // 31/31. `expected` is derived from each document's own `terms` through the module the
  // island imports, so a row that stops rendering a chip it owes fails here, and the detail
  // line names which row and which side moved.
  const owed = rows.map((row) => {
    const terms = documents.get(row.href)?.terms ?? [];
    return {
      href: row.href,
      shown: row.chips.length,
      expected: matchedTerms(terms, termQuery).length,
    };
  });
  check(
    "every row shows exactly the chips its own document's terms call for",
    owed.length > 0 &&
      owed.some((row) => row.expected > 0) &&
      owed.every((row) => row.shown === row.expected),
    owed.map((row) => `${row.href}: ${row.shown}/${row.expected}`).join(' · '),
  );
  check(
    "every chip is one of that document's own terms and carries the query",
    // `chipped.length > 0` as well as the `every`: an empty list satisfies `every`, and
    // the control that removes the chips showed this row passing on nothing at all.
    chipped.length > 0 &&
      chipped.every((row) =>
        row.chips.every((chip) => {
          const terms = documents.get(row.href)?.terms ?? [];
          return terms.includes(chip.text) && chip.text.toLowerCase().includes(termQuery);
        }),
      ),
    chipped
      .map((row) => `${row.href}: ${row.chips.map((chip) => chip.text).join(', ')}`)
      .join(' · '),
  );
  check(
    'a chip explains a row whose title and summary lack the word',
    chipped.some(
      (row) =>
        !row.title.toLowerCase().includes(termQuery) &&
        !row.summary.toLowerCase().includes(termQuery),
    ),
    chipped
      .map(
        (row) =>
          `${row.title}${row.summary.toLowerCase().includes(termQuery) ? ' (summary has it)' : ''}`,
      )
      .join(' · '),
  );
  // Styled, not plain text: the chips are built by the island, so their rules are the
  // `:global()` half of the same stylesheet the rows use.
  check(
    'the chips are painted, not bare text',
    chipped.length > 0 &&
      chipped.every((row) => row.chips.every((chip) => chip.background !== 'rgba(0, 0, 0, 0)')),
    chipped[0]?.chips.map((chip) => `${chip.text} ${chip.background}`).join(', ') ?? 'no chips',
  );
  // The fill alone is not a boundary: the chip's tint is the same tint the active row
  // uses, so on that row it measured 1.00:1 and the pill dissolved into bare text (F43).
  // The row asserts the border's ratio against the row it sits in, not its presence — and
  // it moves the selection first, because the active row is the state F43 is about.
  await page.keyboard.press('ArrowDown');
  checkChipBoundary('light', await readCues(page));

  // Leave the field as the later blocks expect it: block 10 types its own chain.
  await page.fill(INPUT, '');
  await page.waitForFunction(
    (selector) => (document.querySelector(selector).textContent ?? '').trim() === '',
    STATUS,
    { timeout: 5000 },
  );
}

// 10. A count that does not change is re-announced in the same words — measured by
// observing the region, not by reading its final text once.
{
  // Three prefixes whose totals are equal, read from the module rather than assumed: a
  // chain that changed the count would still exercise the region, but it would prove
  // nothing about re-announcing an unchanged answer. `re`, `rea`, `read` all match five of
  // the five documents; `readi` drops to two, which is why the chain stops at `read`.
  const chain = ['re', 'rea', 'read'];
  const totals = chain.map((prefix) => searchIndex(index, prefix).total);
  check(
    'the stability row uses a chain whose match count does not change',
    new Set(totals).size === 1 && totals[0] > 0,
    chain.map((prefix, at) => `${prefix}=${totals[at]}`).join(' '),
  );

  await page.fill(INPUT, chain[0]);
  await page.waitForFunction(
    (selector) => /\d/.test(document.querySelector(selector).textContent ?? ''),
    STATUS,
    { timeout: 5000 },
  );
  const first = await page.evaluate(
    (selector) => (document.querySelector(selector).textContent ?? '').trim(),
    STATUS,
  );

  // Attached after the first query has settled, so what it records is the region's text
  // after each keystroke of the rest of the chain. A message that embedded the query
  // records `5 matches for “rea”` and then `5 matches for “read”` here; a count-only
  // message records `5 matches` twice, which is the point of not embedding it.
  await page.evaluate((selector) => {
    const region = document.querySelector(selector);
    window.__announcements = [];
    new MutationObserver(() => {
      window.__announcements.push((region.textContent ?? '').trim());
    }).observe(region, { childList: true, characterData: true, subtree: true });
  }, STATUS);

  for (const prefix of chain.slice(1)) {
    await page.fill(INPUT, prefix);
    // Longer than `ANNOUNCE_DELAY_MS` (120 ms), so each keystroke's announcement has been
    // written before the next one is typed.
    await page.waitForTimeout(400);
  }

  const announcements = await page.evaluate(() => window.__announcements);
  const distinct = [...new Set(announcements)];
  check(
    'at least one keystroke that does not change the count re-announces the same words',
    // At least one mutation, so the observer is proven to be attached to a region the
    // component writes to; one distinct value, so no keystroke changed the words.
    announcements.length > 0 && distinct.length === 1 && distinct[0] === first,
    `${announcements.length} mutation(s), distinct: ${distinct.map((text) => `"${text}"`).join(' ') || 'none'}`,
  );
}

// 11. The half of the token rule the shipped corpus cannot show (F60). `rss` is the only
// term the chip rows above exercise, and no `+`/`#` drift changes it: dropping `#` from
// `tokens()` left this whole harness at 36/36 while the unit row failed. The rows could
// not bite, so this one brings its own document — the real index plus one entry whose terms
// are `C++` and `C#` — and asks it twice. That document's own terms say exactly one of the
// two matches, so exactly one chip is owed each time.
//
// The two queries are not interchangeable, and one alone would leave half the rule
// unmeasured: dropping `#` leaves `c++` whole (`['c++']` either way) and turns `c#` into
// `c`, while dropping `+` does the mirror — so `c#` discriminates the `#` axis and `c++`
// the `+` axis. Measured, each row reds by its own name under its own drift and neither
// reds under the other's.
//
// Served through the page's own request rather than by adding a post to the content
// collection, so the check stays in the harness and no reader sees it.
{
  const FIXTURE = {
    href: '/fixture/c-sharp',
    kind: 'article',
    title: 'C# and C++ in one document',
    summary: 'Served to this check only, never to a reader.',
    terms: ['C++', 'C#'],
    body: '',
  };
  const withFixture = { ...index, documents: [...index.documents, FIXTURE] };
  const servesIndex = (url) => url.pathname === INDEX_PATH;
  await page.route(servesIndex, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(withFixture),
    }),
  );

  const fixtureNav = await navigate(page, `${baseUrl}/search`, {
    label: 'light /search with the C++/C# fixture',
  });
  /** The chips the fixture row carries for one query, or `null` when the row is not listed. */
  const fixtureChips = async (query) => {
    await page.fill(INPUT, query);
    await page.waitForFunction(
      (selector) => document.querySelectorAll(`${selector} [role="option"]`).length > 0,
      LIST,
      { timeout: 5000 },
    );
    return page.evaluate(
      ([listSelector, href]) => {
        const option = [...document.querySelectorAll(`${listSelector} [role="option"]`)].find(
          (node) => node.getAttribute('href') === href,
        );
        return option === undefined
          ? null
          : [...option.querySelectorAll('.search__term')].map((chip) =>
              (chip.textContent ?? '').trim(),
            );
      },
      [LIST, FIXTURE.href],
    );
  };

  const axes = [
    { axis: '#', query: 'c#', chip: 'C#' },
    { axis: '+', query: 'c++', chip: 'C++' },
  ];

  if (!fixtureNav.ok) {
    for (const { axis } of axes) {
      check(`a token keeps its \`${axis}\` when the rule splits on it`, false, 'did not load');
    }
  } else {
    for (const { axis, query, chip } of axes) {
      const chips = await fixtureChips(query);
      check(
        `a token keeps its \`${axis}\` when the rule splits on it`,
        chips !== null && chips.length === 1 && chips[0] === chip,
        chips === null
          ? `the fixture row is not listed for "${query}" (${searchIndex(withFixture, query).total} result(s))`
          : `${chips.length} chip(s): ${chips.join(', ') || 'none'}`,
      );
    }
  }

  // Ordered deliberately: the route is removed before the next block counts index requests
  // on `/blog`, so every later row reads the real index again. Moving this line would make
  // the whole rest of the run measure the fixture and still read green.
  await page.unroute(servesIndex);
}

// 12. The index is not fetched on any other page.
{
  const before = indexResponses.length;
  const other = await navigate(page, `${baseUrl}/blog`, { label: 'light /blog' });
  if (!other.ok) {
    check('the index is not fetched on /blog', false, '/blog did not load');
  } else {
    const combobox = await page.evaluate(() => document.querySelector('[data-search]') !== null);
    check(
      'the index is not fetched on /blog',
      indexResponses.length === before,
      `${indexResponses.length - before} request(s) on /blog`,
    );
    check('no combobox is rendered on /blog', combobox === false);
  }
}

// 13. Both cues in the dark scheme. Every colour here is a `light-dark()` token, so a ratio
// measured in one scheme says nothing about the other: the tint is 1.15:1 in light and
// 1.20:1 in dark, and a border picked for the light value can still vanish in the dark one.
{
  const darkContext = await browser.newContext({ colorScheme: 'dark' });
  const darkPage = await darkContext.newPage();
  const darkNav = await navigate(darkPage, `${baseUrl}/search`, {
    label: 'dark /search (contrast)',
  });
  if (!darkNav.ok) {
    check(`the selection cue reaches ${MIN_CUE_CONTRAST}:1 in dark`, false, '/search did not load');
    check(`the chip boundary reaches ${MIN_CUE_CONTRAST}:1 in dark`, false, '/search did not load');
  } else {
    await darkPage.fill(INPUT, 'rss');
    await darkPage.waitForFunction(
      (selector) => document.querySelectorAll(`${selector} [role="option"]`).length > 0,
      LIST,
      { timeout: 5000 },
    );
    await darkPage.keyboard.press('ArrowDown');
    const darkCues = await readCues(darkPage);
    checkCue('dark', darkCues);
    checkChipBoundary('dark', darkCues);
  }
  await darkContext.close();
}

// 14. axe over /search with the listbox open, both schemes.
for (const scheme of ['light', 'dark']) {
  const axeContext = await browser.newContext({ colorScheme: scheme });
  const axePage = await axeContext.newPage();
  const axeNav = await navigate(axePage, `${baseUrl}/search`, { label: `${scheme} /search (axe)` });
  if (!axeNav.ok) {
    check(`axe ${scheme} /search with the list open: serious=0`, false, 'did not load');
    await axeContext.close();
    continue;
  }
  await axePage.fill(INPUT, query);
  await axePage.waitForFunction(
    (selector) => document.querySelectorAll(`${selector} [role="option"]`).length > 0,
    LIST,
    { timeout: 5000 },
  );
  await axePage.keyboard.press('ArrowDown');
  const axeResults = await new AxeBuilder({ page: axePage })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'])
    .analyze();
  const serious = axeResults.violations.filter(
    (violation) => violation.impact === 'critical' || violation.impact === 'serious',
  );
  const contrast = axeResults.violations.filter((violation) => violation.id === 'color-contrast');
  check(
    `axe ${scheme} /search with the list open: serious=0, contrast=0`,
    serious.length === 0 && contrast.length === 0,
    `violations=${axeResults.violations.length} serious=${serious.length} contrast=${contrast.length} nodes=${axeResults.violations.reduce((sum, violation) => sum + violation.nodes.length, 0)}`,
  );
  for (const violation of axeResults.violations) {
    console.log(`  - [${violation.impact}] ${violation.id}: ${violation.help}`);
    for (const node of violation.nodes.slice(0, 5)) {
      console.log(`      ${node.target.join(' ')} :: ${node.failureSummary?.split('\n')[0] ?? ''}`);
    }
  }
  await axeContext.close();
}

await context.close();
await browser.close();

const failed = results.filter((result) => !result.ok);
console.log(`\n${results.length - failed.length}/${results.length} search checks passed`);
if (failed.length > 0) {
  process.exitCode = 1;
}
