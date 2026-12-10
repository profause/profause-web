/**
 * Accessibility and layout verification against a real browser and the built site.
 *
 * Usage:
 *   node apps/web/scripts/verify/a11y.mjs [baseUrl] [route...]
 *
 * Runs axe-core on every route in both colour schemes and fails on any
 * critical/serious violation. The `color-contrast` rule is reported separately so a
 * "0 critical" result cannot hide a contrast regression behind an unrelated rule.
 *
 * `landmark-*` violations fail at **any** impact, which is the one place this file is
 * stricter than "critical or serious". F21 was exactly that class and it went green here
 * for months: `/admin` nested a `<main>` inside `BaseLayout`'s, axe reported three
 * `moderate` landmark rules, and a harness that only counts serious ones called it a
 * pass. The impact of a landmark rule describes how the markup confuses assistive
 * technology, not whether a page is wrong — two `main` landmarks is never a judgement
 * call. This is deliberately not "fail on every moderate": that would red the build on
 * rules nobody has triaged, which is a different decision and not this one.
 *
 * Requires `playwright` and `@axe-core/playwright`, which are exact-pinned
 * `devDependencies` of `apps/web`; the browser itself comes from
 * `npx playwright install chromium` (README, "Browser checks").
 */
import { AxeBuilder } from '@axe-core/playwright';
import { chromium } from 'playwright';
import { navigate } from './navigate.mjs';

const baseUrl = process.argv[2] ?? 'http://127.0.0.1:5050';
const routes = process.argv.slice(3);
if (routes.length === 0) {
  routes.push('/');
}

const browser = await chromium.launch();
let failures = 0;

for (const scheme of ['light', 'dark']) {
  const context = await browser.newContext({ colorScheme: scheme });
  for (const route of routes) {
    const page = await context.newPage();
    const nav = await navigate(page, `${baseUrl}${route}`, { label: `${scheme} ${route}` });
    if (!nav.ok) {
      // Already printed with the elapsed time and the load average: a route that never
      // loaded cannot be judged for accessibility, and that is a failure, not a skip.
      failures += 1;
      await page.close();
      continue;
    }
    const status = nav.response?.status() ?? 0;
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'])
      .analyze();

    const serious = results.violations.filter(
      (violation) => violation.impact === 'critical' || violation.impact === 'serious',
    );
    const contrast = results.violations.filter((violation) => violation.id === 'color-contrast');
    // Any impact: see the docstring. A landmark rule firing is a structural defect, and
    // its impact being `moderate` is why this file used to miss it.
    const landmark = results.violations.filter((violation) => violation.id.startsWith('landmark-'));
    const statusOk = status === 200 || status === 404;
    if (serious.length > 0 || contrast.length > 0 || landmark.length > 0 || !statusOk) {
      failures += 1;
    }

    console.log(
      `${serious.length === 0 && contrast.length === 0 && landmark.length === 0 && statusOk ? 'PASS' : 'FAIL'} ` +
        `${scheme.padEnd(5)} ${route} status=${status} violations=${results.violations.length} ` +
        `serious=${serious.length} contrast=${contrast.length} landmark=${landmark.length} ` +
        `nodes=${results.violations.reduce((sum, v) => sum + v.nodes.length, 0)}`,
    );
    for (const violation of results.violations) {
      console.log(`  - [${violation.impact}] ${violation.id}: ${violation.help}`);
      for (const node of violation.nodes.slice(0, 5)) {
        console.log(
          `      ${node.target.join(' ')} :: ${node.failureSummary?.split('\n')[0] ?? ''}`,
        );
      }
    }
    await page.close();
  }
  await context.close();
}

await browser.close();
if (failures > 0) {
  console.log(`\n${failures} route/scheme combination(s) failed`);
  process.exitCode = 1;
} else {
  console.log('\nall route/scheme combinations passed');
}
