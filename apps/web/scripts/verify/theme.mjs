/**
 * Colour-scheme verification (P2-01) against a real browser and the built site.
 *
 * Usage: node apps/web/scripts/verify/theme.mjs [baseUrl] [otherRoute]
 *
 * What it proves, in order:
 *   1. a first visit with no stored choice follows `prefers-color-scheme`;
 *   2. the toggle changes the rendered scheme and persists it in localStorage;
 *   3. a reload and a navigation to another route keep the choice, and the scheme
 *      is already applied at DOMContentLoaded — the first observable moment;
 *   4. clicking again when the target equals the system preference clears the
 *      stored value, so the site follows the OS again;
 *   5. an OS change while the page is open is picked up without a reload.
 *
 * The rendered scheme is read from the actual body background colour and compared
 * with the palette values in `src/styles/tokens.css`, so a token change cannot
 * silently make this check meaningless.
 *
 * Requires `playwright` installed locally (it is not in package.json; see the
 * Phase 2 report).
 */
/* global document, getComputedStyle, localStorage -- the probe and waitForFunction callbacks run in the browser. */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { navigate } from './navigate.mjs';

const baseUrl = process.argv[2] ?? 'http://127.0.0.1:5050';
/** A second route that exists in the build, to prove the choice survives navigation. */
const otherRoute = process.argv[3] ?? '/';
const META = 'meta[name="color-scheme"]';

const tokensPath = fileURLToPath(new URL('../../src/styles/tokens.css', import.meta.url));
const tokensCss = readFileSync(tokensPath, 'utf8');

function paletteRgb(tokenName) {
  const match = tokensCss.match(new RegExp(`${tokenName}:\\s*(#[0-9a-fA-F]{6})`));
  if (match === null) {
    throw new Error(`${tokenName} not found in ${tokensPath}`);
  }
  const hex = match[1];
  const [r, g, b] = [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16));
  return `rgb(${r}, ${g}, ${b})`;
}

const CANVAS = {
  light: paletteRgb('--palette-canvas-light'),
  dark: paletteRgb('--palette-canvas-dark'),
};
const schemeOf = (canvas) =>
  Object.keys(CANVAS).find((key) => CANVAS[key] === canvas) ?? `unknown(${canvas})`;

const results = [];
function check(name, actual, expected) {
  const ok = actual === expected;
  results.push({ name, ok, actual, expected });
  console.log(
    `${ok ? 'PASS' : 'FAIL'} ${name}: ${JSON.stringify(actual)} (expected ${JSON.stringify(expected)})`,
  );
}

const probe = ([metaSelector]) => ({
  meta: document.querySelector(metaSelector)?.getAttribute('content') ?? null,
  canvas: getComputedStyle(document.body).backgroundColor,
  stored: localStorage.getItem('color-scheme'),
  label: document.querySelector('[data-theme-toggle-label]')?.textContent ?? '',
});

async function open(context, path) {
  const page = await context.newPage();
  const nav = await navigate(page, `${baseUrl}${path}`, {
    label: `theme ${path}`,
    waitUntil: 'domcontentloaded',
  });
  if (!nav.ok) {
    // The scheme cannot be read from a page that never loaded, and the diagnosis is
    // already on stdout; ending here keeps the failure about the machine.
    process.exit(1);
  }
  return page;
}

const browser = await chromium.launch();

// 1. First visit: no stored choice → the system preference decides the scheme.
for (const systemScheme of ['light', 'dark']) {
  const context = await browser.newContext({ colorScheme: systemScheme });
  const page = await open(context, '/');
  const state = await page.evaluate(probe, [META]);
  check(`first visit, system ${systemScheme}: meta`, state.meta, 'light dark');
  check(
    `first visit, system ${systemScheme}: rendered scheme`,
    schemeOf(state.canvas),
    systemScheme,
  );
  check(`first visit, system ${systemScheme}: nothing stored`, state.stored, null);
  await context.close();
}

// 2. Toggle → override; 3. reload and navigation keep it.
{
  const context = await browser.newContext({ colorScheme: 'light' });
  const page = await open(context, '/');

  await page.getByRole('button', { name: /switch to dark theme/i }).click();
  const afterClick = await page.evaluate(probe, [META]);
  check('toggle click: meta', afterClick.meta, 'dark');
  check('toggle click: rendered scheme', schemeOf(afterClick.canvas), 'dark');
  check('toggle click: stored', afterClick.stored, 'dark');
  check('toggle click: label announces the next action', afterClick.label, 'Switch to light theme');

  await page.reload({ waitUntil: 'domcontentloaded' });
  const afterReload = await page.evaluate(probe, [META]);
  check('reload: meta already applied', afterReload.meta, 'dark');
  check('reload: rendered scheme', schemeOf(afterReload.canvas), 'dark');
  check('reload: still stored', afterReload.stored, 'dark');

  const moved = await navigate(page, `${baseUrl}${otherRoute}`, {
    label: `theme navigation to ${otherRoute}`,
    waitUntil: 'domcontentloaded',
  });
  if (!moved.ok) {
    process.exit(1);
  }
  const afterRoute = await page.evaluate(probe, [META]);
  check(`navigation to ${otherRoute}: meta already applied`, afterRoute.meta, 'dark');
  check(`navigation to ${otherRoute}: rendered scheme`, schemeOf(afterRoute.canvas), 'dark');

  // 4. Undo: the target equals the system preference → the stored value is cleared.
  const back = await navigate(page, `${baseUrl}/`, {
    label: 'theme navigation back to /',
    waitUntil: 'domcontentloaded',
  });
  if (!back.ok) {
    process.exit(1);
  }
  await page.getByRole('button', { name: /switch to light theme/i }).click();
  const afterUndo = await page.evaluate(probe, [META]);
  check('undo: meta back to system', afterUndo.meta, 'light dark');
  check('undo: stored value cleared', afterUndo.stored, null);
  check('undo: rendered scheme follows the system again', schemeOf(afterUndo.canvas), 'light');

  await context.close();
}

// 5. The OS flips while the page is open: CSS follows it, the label catches up.
{
  const context = await browser.newContext({ colorScheme: 'light' });
  const page = await open(context, '/');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForFunction(
    () =>
      document.querySelector('[data-theme-toggle-label]')?.textContent === 'Switch to light theme',
    undefined,
    { timeout: 2000 },
  );
  const after = await page.evaluate(probe, [META]);
  check('system change while open, no override: rendered scheme', schemeOf(after.canvas), 'dark');
  check('system change while open: label updated', after.label, 'Switch to light theme');
  await context.close();
}

await browser.close();

const failed = results.filter((result) => !result.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length > 0) {
  process.exitCode = 1;
}
