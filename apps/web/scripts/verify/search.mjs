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

  // An active row that looks like every other row is a combobox where Enter opens
  // something the reader cannot see (F39). Read from computed style, because the failure
  // was exactly a stylesheet that never applied: the attributes were right, the scoped
  // selector matched no element, and every row computed a transparent background.
  const painted = await page.evaluate((listSelector) => {
    const options = [...document.querySelectorAll(`${listSelector} [role="option"]`)];
    return options.map((option) => ({
      selected: option.getAttribute('aria-selected'),
      background: getComputedStyle(option).backgroundColor,
      display: getComputedStyle(option).display,
    }));
  }, LIST);
  const activeRow = painted.find((row) => row.selected === 'true');
  const others = painted.filter((row) => row.selected !== 'true');
  check(
    'the active option is visually distinct from the others',
    activeRow !== undefined &&
      activeRow.background !== 'rgba(0, 0, 0, 0)' &&
      others.every((row) => row.background !== activeRow.background),
    `active ${String(activeRow?.background)}, others ${[...new Set(others.map((row) => row.background))].join(' ') || 'none'}`,
  );
  check(
    'the option rows are laid out as rows, not as inline text',
    painted.every((row) => row.display === 'grid'),
    `display: ${[...new Set(painted.map((row) => row.display))].join(' ')}`,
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

// 11. The index is not fetched on any other page.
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

// 12. axe over /search with the listbox open, both schemes.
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
