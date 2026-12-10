/**
 * Responsive verification (P2-02) — "no horizontal scroll at 320/375/768/1280 px".
 *
 * Usage: node apps/web/scripts/verify/responsive.mjs [baseUrl] [outDir] [route...]
 *
 * For every width and route it measures `documentElement.scrollWidth` against the
 * viewport, and when a page does overflow it names the elements whose box extends
 * past the right edge — a bare "scrollWidth > innerWidth" would say nothing about
 * what to fix. Screenshots are written for every combination as evidence.
 *
 * Requires `playwright` installed locally (it is not in package.json; see the
 * Phase 2 report).
 */
/* global document, getComputedStyle, window -- the measurement callback runs in the browser. */
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { navigate } from './navigate.mjs';

const baseUrl = process.argv[2] ?? 'http://127.0.0.1:5050';
const outDir = process.argv[3] ?? '/tmp/profause-responsive';
const routes = process.argv.slice(4);
if (routes.length === 0) {
  routes.push('/', '/about', '/projects', '/blog', '/news');
}

const WIDTHS = [320, 375, 768, 1280];
mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch();
let failures = 0;

for (const width of WIDTHS) {
  const context = await browser.newContext({
    viewport: { width, height: 900 },
    deviceScaleFactor: 1,
    colorScheme: 'light',
  });
  for (const route of routes) {
    const page = await context.newPage();
    const nav = await navigate(page, `${baseUrl}${route}`, { label: `${width}px ${route}` });
    if (!nav.ok) {
      // The diagnosis is already printed, with the elapsed time and the load average
      // ahead of the route name: this is a failed route, not a failed layout.
      failures += 1;
      await page.close();
      continue;
    }

    const measurement = await page.evaluate(() => {
      const viewport = window.innerWidth;
      const doc = document.documentElement;
      const offenders = [];
      // An element inside a scrolling container (a `pre` with overflow-x: auto) is
      // allowed to be wider than the viewport — that is the container doing its job,
      // not the page overflowing. Only elements the document itself would scroll count.
      const insideScroller = (element) => {
        for (let node = element.parentElement; node !== null; node = node.parentElement) {
          const overflowX = getComputedStyle(node).overflowX;
          if (overflowX === 'auto' || overflowX === 'scroll' || overflowX === 'hidden') {
            return true;
          }
        }
        return false;
      };

      for (const element of document.querySelectorAll('body *')) {
        const rect = element.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) {
          continue;
        }
        if ((rect.right > viewport + 1 || rect.left < -1) && !insideScroller(element)) {
          offenders.push(
            `${element.tagName.toLowerCase()}${
              element.className && typeof element.className === 'string'
                ? `.${element.className.trim().split(/\s+/).slice(0, 3).join('.')}`
                : ''
            } [${Math.round(rect.left)}..${Math.round(rect.right)}]`,
          );
        }
      }
      return {
        viewport,
        scrollWidth: doc.scrollWidth,
        clientWidth: doc.clientWidth,
        offenders: offenders.slice(0, 6),
      };
    });

    const slug = route === '/' ? 'home' : route.replace(/\//g, '-').replace(/^-/, '');
    const shot = `${outDir}/${slug}-${width}.png`;
    await page.screenshot({ path: shot, fullPage: true });

    const ok = measurement.scrollWidth <= measurement.viewport;
    if (!ok) {
      failures += 1;
    }
    console.log(
      `${ok ? 'PASS' : 'FAIL'} ${String(width).padEnd(4)} ${route.padEnd(10)} ` +
        `scrollWidth=${measurement.scrollWidth} viewport=${measurement.viewport} ` +
        `overflow=${measurement.scrollWidth - measurement.viewport}`,
    );
    for (const offender of measurement.offenders) {
      console.log(`        extends past the viewport: ${offender}`);
    }
    await page.close();
  }
  await context.close();
}

await browser.close();
console.log(`\nscreenshots: ${outDir}`);
if (failures > 0) {
  console.log(
    `${failures} width/route combination(s) failed (overflow, or a route that never loaded)`,
  );
  process.exitCode = 1;
} else {
  console.log('no horizontal overflow at any tested width');
}
