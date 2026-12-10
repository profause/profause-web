/**
 * Keyboard verification (P2-02, reused for P2-09).
 *
 * Usage: node apps/web/scripts/verify/keyboard.mjs [baseUrl]
 *
 * What it proves:
 *   1. at 1280px, Tab reaches every primary nav link and the theme toggle, in DOM
 *      order, and each focused element shows a visible focus ring;
 *   2. at 375px the desktop nav is not focusable, the menu trigger is, Enter opens
 *      the modal menu, focus lands on Close, Tab stays inside the menu (the browser
 *      traps it), every nav link is reachable there, Escape closes the menu and
 *      focus returns to the trigger;
 *   3. the skip link is the first tab stop and moves focus to <main>.
 *
 * Requires `playwright`, an exact-pinned `devDependency` of `apps/web`; the browser
 * itself comes from `npx playwright install chromium` (README, "Browser checks").
 */
/* global document, getComputedStyle, window */
import { chromium } from 'playwright';
import { navigate } from './navigate.mjs';

const baseUrl = process.argv[2] ?? 'http://127.0.0.1:5050';
const NAV = ['/about', '/projects', '/blog', '/news'];

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ` — ${detail}`}`);
}

const describeFocus = () => {
  const active = document.activeElement;
  if (active === null || active === document.body) {
    return { tag: 'body', href: null, label: '', outline: '' };
  }
  const style = getComputedStyle(active);
  return {
    tag: active.tagName.toLowerCase(),
    href: active.getAttribute('href'),
    label: (active.getAttribute('aria-label') ?? active.textContent ?? '')
      .trim()
      .replace(/\s+/g, ' ')
      .slice(0, 48),
    outline: `${style.outlineStyle} ${style.outlineWidth}`,
  };
};

/** Load the page or end the run: the walkthrough has nothing to measure without it. */
async function load(page, path, label) {
  const nav = await navigate(page, `${baseUrl}${path}`, { label });
  if (!nav.ok) {
    process.exit(1);
  }
  return nav;
}

const browser = await chromium.launch();

// 1 + 3. Desktop tab order and the skip link.
{
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  await load(page, '/', 'keyboard tab order at 1280px');

  const order = [];
  for (let index = 0; index < 12; index += 1) {
    await page.keyboard.press('Tab');
    order.push(await page.evaluate(describeFocus));
  }
  console.log('tab order at 1280px:');
  for (const [index, entry] of order.entries()) {
    console.log(
      `  ${index + 1}. ${entry.tag} ${entry.href ?? ''} "${entry.label}" outline=${entry.outline}`,
    );
  }

  check('skip link is the first tab stop', /skip to content/i.test(order[0].label), order[0].label);

  const reachedHrefs = new Set(order.map((entry) => entry.href).filter((href) => href !== null));
  for (const href of NAV) {
    check(`Tab reaches the ${href} nav link`, reachedHrefs.has(href));
  }
  check(
    'Tab reaches the theme toggle',
    order.some((entry) => /switch to .* theme/i.test(entry.label)),
  );
  check(
    'every focused element shows a visible outline',
    order.filter((entry) => entry.tag !== 'body').every((entry) => !/^none/.test(entry.outline)),
    order.map((entry) => entry.outline).join(' | '),
  );

  // The skip link must actually move focus into the content.
  await load(page, '/', 'keyboard skip link at 1280px');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  const afterSkip = await page.evaluate(() => ({
    id: document.activeElement?.id ?? '',
    tag: document.activeElement?.tagName.toLowerCase() ?? '',
    hash: window.location.hash,
  }));
  check(
    'activating the skip link focuses <main id="main">',
    afterSkip.id === 'main' && afterSkip.tag === 'main',
    JSON.stringify(afterSkip),
  );

  await context.close();
}

// 2. Mobile menu.
{
  const context = await browser.newContext({ viewport: { width: 375, height: 800 } });
  const page = await context.newPage();
  await load(page, '/', 'keyboard mobile menu at 375px');

  const desktopNavHidden = await page.evaluate(() => {
    const nav = document.querySelector('header nav');
    return nav === null ? 'missing' : getComputedStyle(nav).display;
  });
  check('desktop nav is hidden at 375px', desktopNavHidden === 'none', desktopNavHidden);

  const trigger = page.getByRole('button', { name: /open menu/i });
  check('menu trigger is visible at 375px', await trigger.isVisible());
  check(
    'menu trigger reports a collapsed state',
    (await trigger.getAttribute('aria-expanded')) === 'false',
  );
  check(
    'its dialog starts closed',
    await page.evaluate(() => {
      const dialog = document.querySelector('[data-site-menu]');
      return dialog !== null && !dialog.open;
    }),
  );

  await trigger.focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('[data-site-menu]')?.open === true);
  const openedState = await page.evaluate(() => ({
    expanded: document.querySelector('[data-site-menu-open]')?.getAttribute('aria-expanded'),
    focus: document.activeElement?.textContent?.trim().replace(/\s+/g, ' ').slice(0, 40) ?? '',
    modal: document.querySelector('[data-site-menu]')?.matches(':modal') ?? false,
  }));
  check(
    'Enter opens the menu dialog modally',
    openedState.modal === true,
    JSON.stringify(openedState),
  );
  check('trigger flips to aria-expanded=true', openedState.expanded === 'true');
  check(
    'focus moves to the Close control',
    /close menu/i.test(openedState.focus),
    openedState.focus,
  );

  const menuHrefs = [];
  for (let index = 0; index < 6; index += 1) {
    await page.keyboard.press('Tab');
    const entry = await page.evaluate(describeFocus);
    menuHrefs.push(entry.href);
    // Focus may pass through the browser chrome (Chromium reports `body` while the
    // address bar has focus, which is not part of the document). What must never
    // happen is focus landing on a page element outside the dialog.
    const focusLocation = await page.evaluate(() => {
      const dialog = document.querySelector('[data-site-menu]');
      const active = document.activeElement;
      if (dialog?.contains(active)) {
        return 'menu';
      }
      return active === null || active === document.body ? 'browser-chrome' : 'page';
    });
    check(
      `Tab ${index + 1} does not reach the page outside the menu`,
      focusLocation !== 'page',
      focusLocation,
    );
  }
  for (const href of NAV) {
    check(`the menu offers the ${href} link`, menuHrefs.includes(href));
  }

  await page.keyboard.press('Escape');
  // The dialog's `close` event is queued, so wait for the state it syncs rather
  // than sampling immediately after the key press.
  await page.waitForFunction(
    () =>
      document.querySelector('[data-site-menu]')?.open === false &&
      document.querySelector('[data-site-menu-open]')?.getAttribute('aria-expanded') === 'false',
  );
  const closed = await page.evaluate(() => ({
    expanded: document.querySelector('[data-site-menu-open]')?.getAttribute('aria-expanded'),
    focusIsTrigger: document.activeElement?.hasAttribute('data-site-menu-open') ?? false,
  }));
  check('Escape closes the menu', closed.expanded === 'false');
  check('focus returns to the trigger', closed.focusIsTrigger === true);

  await context.close();
}

await browser.close();
const failed = results.filter((result) => !result.ok);
console.log(`\n${results.length - failed.length}/${results.length} keyboard checks passed`);
if (failed.length > 0) {
  process.exitCode = 1;
}
