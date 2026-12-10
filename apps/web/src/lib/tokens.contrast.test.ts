import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * P2-01 acceptance: "axe run reports no color-contrast violations in both
 * themes". axe needs a browser, so that run lives outside `npm test`; this test is
 * the part that can be checked on every commit — it parses the real token file and
 * asserts the WCAG ratio of every foreground/background pair the site uses.
 *
 * It reads `src/styles/tokens.css` with a small parser rather than importing the
 * values, because the file is the artifact that ships. If the parse fails the test
 * fails, which is the point: a green run must not be a run over zero pairs.
 */

const tokensPath = fileURLToPath(new URL('../styles/tokens.css', import.meta.url));
const css = readFileSync(tokensPath, 'utf8');

type Rgb = readonly [number, number, number];

const declarations = new Map<string, string>();
for (const match of css.matchAll(/(--[a-zA-Z0-9-]+)\s*:\s*([^;]+);/g)) {
  declarations.set(match[1]!, match[2]!.replace(/\s+/g, ' ').trim());
}

function resolveToken(name: string, depth = 0): string {
  const value = declarations.get(name);
  if (value === undefined) {
    throw new Error(`token ${name} is not declared in tokens.css`);
  }
  if (depth > 12) {
    throw new Error(`token ${name} resolves too deeply (cycle?)`);
  }
  return value.replace(/var\((--[a-zA-Z0-9-]+)\)/g, (_, inner: string) =>
    resolveToken(inner, depth + 1),
  );
}

function parseHex(value: string): Rgb {
  const match = value.match(/^#([0-9a-f]{6})$/i);
  if (match === null) {
    throw new Error(`expected a 6-digit hex colour, got "${value}"`);
  }
  const hex = match[1]!;
  return [
    parseInt(hex.slice(0, 2), 16),
    parseInt(hex.slice(2, 4), 16),
    parseInt(hex.slice(4, 6), 16),
  ];
}

/** The two values of a `light-dark()` token, in that order. */
function schemesOf(name: string): { light: Rgb; dark: Rgb } {
  const value = resolveToken(name);
  const match = value.match(/^light-dark\(\s*(.+?)\s*,\s*(.+?)\s*\)$/s);
  if (match === null) {
    throw new Error(`token ${name} is not a light-dark() pair: "${value}"`);
  }
  return { light: parseHex(match[1]!), dark: parseHex(match[2]!) };
}

function relativeLuminance([r, g, b]: Rgb): number {
  const channel = (value: number): number => {
    const scaled = value / 255;
    return scaled <= 0.04045 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrastRatio(a: Rgb, b: Rgb): number {
  const [lighter, darker] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (lighter! + 0.05) / (darker! + 0.05);
}

/** WCAG 2.2 AA: 4.5:1 for text, 3:1 for large text and non-text contrast. */
const PAIRS: ReadonlyArray<{ fg: string; bg: string; min: number; why: string }> = [
  { fg: '--app-ink', bg: '--app-canvas', min: 4.5, why: 'body text' },
  { fg: '--app-ink', bg: '--app-surface', min: 4.5, why: 'text on cards' },
  { fg: '--app-ink-muted', bg: '--app-canvas', min: 4.5, why: 'muted text' },
  { fg: '--app-ink-muted', bg: '--app-surface', min: 4.5, why: 'muted text on cards' },
  { fg: '--app-ink-muted', bg: '--app-surface-sunken', min: 4.5, why: 'muted text in wells' },
  { fg: '--app-accent', bg: '--app-canvas', min: 4.5, why: 'links' },
  { fg: '--app-accent', bg: '--app-surface', min: 4.5, why: 'links on cards' },
  { fg: '--app-accent-hover', bg: '--app-canvas', min: 4.5, why: 'link hover' },
  { fg: '--app-accent-contrast', bg: '--app-accent', min: 4.5, why: 'primary button text' },
  { fg: '--app-focus', bg: '--app-canvas', min: 3, why: 'focus ring' },
  { fg: '--app-focus', bg: '--app-surface', min: 3, why: 'focus ring on cards' },
  { fg: '--app-border-strong', bg: '--app-canvas', min: 3, why: 'meaningful borders' },
];

describe('colour tokens', () => {
  it('parses the token file (a green run must not be a run over nothing)', () => {
    expect(declarations.size).toBeGreaterThan(20);
    expect(declarations.has('--app-ink')).toBe(true);
    expect(declarations.has('--app-canvas')).toBe(true);
    for (const pair of PAIRS) {
      expect(() => schemesOf(pair.fg)).not.toThrow();
      expect(() => schemesOf(pair.bg)).not.toThrow();
    }
  });

  it('declares both schemes and keeps the system default as the baseline', () => {
    expect(css).toMatch(/color-scheme:\s*light dark;/);
    expect(css).toContain(':root:has(> head > meta');
    expect(css).toMatch(/content='dark'\]\s*\)\s*\{\s*color-scheme: dark;/);
    expect(css).toMatch(/content='light'\]\s*\)\s*\{\s*color-scheme: light;/);
  });

  describe.each(PAIRS)('$fg on $bg ($why)', ({ fg, bg, min }) => {
    it.each(['light', 'dark'] as const)('meets %s AA', (scheme) => {
      const foreground = schemesOf(fg)[scheme];
      const background = schemesOf(bg)[scheme];
      const ratio = contrastRatio(foreground, background);
      expect(
        ratio,
        `${fg} (${scheme}) on ${bg} is ${ratio.toFixed(2)}:1, needs ${min}:1`,
      ).toBeGreaterThanOrEqual(min);
    });
  });
});
