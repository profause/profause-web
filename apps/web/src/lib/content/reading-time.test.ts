import { readFileSync } from 'node:fs';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { readingTime, readingTimeLabel, readingTimeMinutes } from './reading-time';

function words(count: number): string {
  return Array.from({ length: count }, (_, index) => `word${index}`).join(' ');
}

const contentRoot = fileURLToPath(new URL('../../content/blog', import.meta.url));

describe('reading time', () => {
  it('returns one minute for a missing or empty body', () => {
    // A badge reading "0 min read" is a bug, not a rounding detail.
    expect(readingTimeMinutes(undefined)).toBe(1);
    expect(readingTimeMinutes('')).toBe(1);
    expect(readingTimeMinutes('   \n  ')).toBe(1);
  });

  it('rounds up rather than down', () => {
    expect(readingTimeMinutes(words(220))).toBe(1);
    expect(readingTimeMinutes(words(221))).toBe(2);
    expect(readingTimeMinutes(words(440))).toBe(2);
    expect(readingTimeMinutes(words(441))).toBe(3);
  });

  it('measures a fenced block at the code rate, not the prose rate', () => {
    // The same 1000 words cost 5 minutes as prose and 2 as code. That difference is
    // the whole reason the code rate exists: counting a long listing as prose
    // overstates every technical article by minutes.
    const codeBody = '```ts\n' + words(1000) + '\n```\n';

    expect(readingTimeMinutes(words(1000))).toBe(5);
    expect(readingTimeMinutes(codeBody)).toBe(2);
  });

  it('counts a ~~~ fence as code too, and says indented code is out of scope', () => {
    // `~~~` is a valid CommonMark fence that MDX renders as code, so an article using it
    // was overstated ~2.5x on exactly the content the code rate exists for.
    const tildes = ['~~~', words(1000), '~~~'].join('\n');

    expect(readingTimeMinutes(words(1000))).toBe(5);
    expect(readingTimeMinutes(tildes)).toBe(2);

    // Out of scope, documented rather than guessed at: a four-space indented block is
    // prose to this counter.
    const indented = words(1000)
      .split(' ')
      .map((word) => `    ${word}`)
      .join('\n');

    expect(readingTimeMinutes(indented)).toBe(5);
  });

  it('adds code time to prose time instead of replacing it', () => {
    // 1000 prose words (4.5 min) plus a 1000-word listing (1.4 min) rounds to 6.
    const body = words(1000) + '\n\n```ts\n' + words(1000) + '\n```\n';

    expect(readingTimeMinutes(body)).toBe(6);
  });

  it('keeps a short snippet well under a minute of its own', () => {
    // 200 prose words plus a three-line snippet: 0.91 + 0.003 minutes rounds to 1.
    const body = words(200) + '\n\n```js\nconst a = 1;\n```\n';

    expect(readingTimeMinutes(body)).toBe(1);
  });

  it('labels the estimate the same way everywhere', () => {
    expect(readingTimeLabel(1)).toBe('1 min read');
    expect(readingTimeLabel(7)).toBe('7 min read');
    expect(readingTime({ body: words(1100) })).toEqual({ minutes: 5, label: '5 min read' });
  });

  it('gives every shipped article a plausible estimate', () => {
    // The real entries, not a fixture: an estimate that comes out at 1 minute or 40
    // for a normal article means the word or code counting is wrong.
    const files = readdirSync(contentRoot).filter((file) => file.endsWith('.mdx'));

    expect(files.length).toBeGreaterThanOrEqual(3);

    for (const file of files) {
      const source = readFileSync(join(contentRoot, file), 'utf8');
      const body = source.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '');
      const { minutes } = readingTime({ body });

      expect(minutes, `${file} → ${minutes} min`).toBeGreaterThanOrEqual(2);
      expect(minutes, `${file} → ${minutes} min`).toBeLessThanOrEqual(8);
    }
  });
});
