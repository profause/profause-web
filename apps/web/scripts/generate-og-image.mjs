/**
 * Generates `apps/web/public/og-default.png` (1200×630), the site-wide Open Graph /
 * Twitter card image (P2-08).
 *
 * Rendered from HTML in Chromium rather than committed from a drawing tool, so the
 * image is reproducible: change the markup below, re-run, and the file in git matches
 * what the script produces. The colours are the light/dark token values from
 * `src/styles/tokens.css`, copied here because a PNG cannot read CSS variables.
 *
 * Usage: node apps/web/scripts/generate-og-image.mjs
 * Requires `playwright` installed locally (not in package.json; see the Phase 2 report).
 */
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const outPath = fileURLToPath(new URL('../public/og-default.png', import.meta.url));

const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <style>
      @page { margin: 0; }
      html, body { margin: 0; padding: 0; }
      body {
        width: 1200px;
        height: 630px;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        padding: 72px 80px;
        box-sizing: border-box;
        background: #0b1120;
        color: #e9eef7;
        font-family: ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif;
        position: relative;
        overflow: hidden;
      }
      .glow {
        position: absolute;
        width: 900px;
        height: 900px;
        right: -320px;
        top: -420px;
        border-radius: 50%;
        background: radial-gradient(circle, rgba(157, 192, 255, 0.28), rgba(11, 17, 32, 0) 62%);
      }
      .eyebrow {
        font-size: 26px;
        letter-spacing: 0.18em;
        text-transform: uppercase;
        color: #9dc0ff;
        margin: 0;
      }
      h1 {
        font-size: 92px;
        line-height: 1.02;
        letter-spacing: -0.03em;
        margin: 24px 0 0;
        font-weight: 620;
      }
      p.lede {
        font-size: 34px;
        line-height: 1.35;
        color: #a7b4c8;
        margin: 28px 0 0;
        max-width: 880px;
      }
      footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: 26px;
        color: #a7b4c8;
        border-top: 2px solid #2b3648;
        padding-top: 28px;
      }
      .stack { display: flex; gap: 14px; }
      .chip {
        border: 2px solid #2b3648;
        border-radius: 999px;
        padding: 8px 20px;
        font-size: 22px;
        color: #a7b4c8;
      }
    </style>
  </head>
  <body>
    <div class="glow"></div>
    <div>
      <p class="eyebrow">profause</p>
      <h1>Engineering notes</h1>
      <p class="lede">Articles, projects and curated news on backend, frontend, infrastructure and AI.</p>
    </div>
    <footer>
      <span>profause.online</span>
      <span class="stack">
        <span class="chip">Astro</span>
        <span class="chip">TypeScript</span>
        <span class="chip">Firebase</span>
      </span>
    </footer>
  </body>
</html>`;

const browser = await chromium.launch();
const page = await browser.newPage({
  viewport: { width: 1200, height: 630 },
  deviceScaleFactor: 1,
});
await page.setContent(html, { waitUntil: 'load' });
await page.screenshot({ path: outPath, type: 'png' });
await browser.close();
console.log(`wrote ${outPath}`);
