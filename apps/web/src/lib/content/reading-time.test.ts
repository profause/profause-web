import { readFileSync } from 'node:fs';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
// Astro's own splitter, the one the build uses, so the shipped-content row below reads
// the frontmatter and the body the way the collection does rather than with a regex.
import { parseFrontmatter } from '@astrojs/internal-helpers/frontmatter';
import {
  CODE_WORDS_PER_MINUTE,
  WORDS_PER_MINUTE,
  readingTime,
  readingTimeLabel,
  readingTimeMinutes,
  splitFencedCode,
} from './reading-time';

/**
 * The plausibility rule for a shipped article's estimate: a ceiling for every entry, and a
 * floor only for a published one. The floor is the half that catches a counting bug; the
 * draft exemption is the half that lets an author save a first paragraph.
 */
function plausible(minutes: number, { draft }: { draft: boolean }): boolean {
  return minutes <= 8 && (draft || minutes >= 2);
}

/**
 * Does this entry count as a draft, according to the frontmatter the build parses?
 *
 * One function, called by both rows below, because a rule that the table re-states is not
 * a control over the rule the shipped row uses: with two copies, reverting the shipped
 * row to text matching left the table green (measured, F63). `parseFrontmatter` is Astro's
 * own splitter and parser (the `timestamp` tag, `merge`, core schema), so this is the tree
 * the collection loader sees, and `draft: False`, `draft: FALSE` and `draft: false  # …`
 * are all the boolean false here rather than one recognised spelling of it.
 */
function draftOf(source: string): boolean {
  return parseFrontmatter(source).frontmatter.draft !== false;
}

function words(count: number): string {
  return Array.from({ length: count }, (_, index) => `word${index}`).join(' ');
}

/**
 * Prose words left after the fenced blocks are removed — the measure the F20 acceptance
 * is written in, where 0 means everything was counted as code.
 */
function proseWords(body: string): number {
  return splitFencedCode(body)
    .prose.trim()
    .split(/\s+/)
    .filter((word) => word.length > 0).length;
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

  it('counts a ~~~ fence as code too (F20 row 5, tildes, 1000 words)', () => {
    // `~~~` is a valid CommonMark fence that MDX renders as code, so an article using it
    // was overstated ~2.5x on exactly the content the code rate exists for.
    const tildes = ['~~~', words(1000), '~~~'].join('\n');

    expect(readingTimeMinutes(words(1000))).toBe(5);
    expect(readingTimeMinutes(tildes)).toBe(2);
    expect(proseWords(tildes)).toBe(0);
    expect(proseWords(['```ts', words(1000), '```'].join('\n'))).toBe(0);
  });

  it('measures a four-backtick block containing a ``` line as code (F20 row 1, 1000 words)', () => {
    // A ```` block whose content includes ``` is content: the nested fence is not a
    // closer, because a closer has to be at least as long as the opener. Removing that
    // clause is the control that must fail this row alone, at 1000 prose words.
    const body = ['````', '```', words(1000), '```', '````'].join('\n');

    expect(proseWords(body)).toBe(0);
    expect(readingTimeMinutes(body)).toBe(2);
  });

  it('measures a fence indented inside a list item as code (F20 row 2, 1000 words)', () => {
    // CommonMark allows up to three spaces of indentation, and a list item can add its
    // own; the old pattern required the fence at column zero, so this block was invisible.
    // The two remaining prose words are the `- item` line, which is the point of the row:
    // they are asserted rather than expected to be zero.
    const body = ['- item', '', '  ```ts', `  ${words(1000)}`, '  ```'].join('\n');

    expect(splitFencedCode(body).prose.trim()).toBe('- item');
    expect(proseWords(body)).toBe(2);
    expect(readingTimeMinutes(body)).toBe(2);
  });

  it('keeps the words after a stray ~~~ inside a ``` block, as the renderer does (F20 row 3, 1000 + 100 words)', () => {
    // A tilde fence does not close a backtick fence, and the built output shows it: a
    // `~~~` line below a ``` opener renders inside the same `<pre>`. The old character-
    // class pair closed on that line, so the 100 words after it counted as prose.
    const body = ['```ts', words(1000), '~~~', words(100)].join('\n');

    expect(proseWords(body)).toBe(0);
    expect(readingTimeMinutes(body)).toBe(2);
  });

  it('does not close a ``` block on a fence carrying an info string (F20 row 4, 1000 + 100 words)', () => {
    // Also measured in the renderer before this test: a ``` js line below an opener stays
    // inside the `<pre>`, so `js` is content and not an info string on a closer.
    const body = ['```ts', words(1000), '``` js', words(100)].join('\n');

    expect(proseWords(body)).toBe(0);
    expect(readingTimeMinutes(body)).toBe(2);
  });

  it('treats an unclosed fence as code to the end of the document (F20 row 6, 1000 words)', () => {
    // What the renderer does, and therefore what the badge says. Before F20 this was
    // documented as prose, and the old pattern left all 1001 words as prose.
    const body = '```ts\n' + words(1000) + '\n';

    expect(proseWords(body)).toBe(0);
    expect(readingTimeMinutes(body)).toBe(2);
  });

  it('still counts a four-space indented block as prose, the one documented limit (F20 row 7, 1000 words)', () => {
    const indented = words(1000)
      .split(' ')
      .map((word) => `    ${word}`)
      .join('\n');

    expect(proseWords(indented)).toBe(1000);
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

  it("counts a CRLF body's fences as fences (F22)", () => {
    // A file written with CRLF line endings left a trailing `\r` on every line, which
    // `OPENS_FENCE` cannot match, so the body had no fences at all: measured, the same
    // 1000-word listing read 5 min with `\r\n` and 2 min with `\n`. Nothing normalises
    // line endings — the repository has no `.gitattributes` — so the wrong badge would
    // publish with exit 0. Both numbers are asserted here: the fixed one and the one the
    // broken split produces, so the difference is on the record rather than in a memory.
    const body = ['```ts', words(1000), '```'].join('\r\n');

    // Both numbers, printed whichever way the assertion goes: the splitter as it ships,
    // and the same body read the pre-fix way (`split('\n')`). Under that split no opening
    // line matches — each ends in `\r` — so the listing's opener and its words become
    // prose, and only the final line (no trailing `\r`, so it does match) is read as code.
    const brokenLines = body.split('\n');
    const brokenProseWords = brokenLines.slice(0, 2).join(' ').trim().split(/\s+/).length;
    const diagnosis = `CRLF body: ${proseWords(body)} prose words and ${readingTimeMinutes(body)} min as it ships, ${brokenProseWords} prose words and ${Math.ceil(brokenProseWords / WORDS_PER_MINUTE)} min under \`split('\\n')\``;

    expect(brokenLines[0]).toBe('```ts\r');
    expect(brokenProseWords).toBe(1001);
    expect(proseWords(body), diagnosis).toBe(0);
    expect(readingTimeMinutes(body), diagnosis).toBe(2);
    // The badge the broken split published: every word at the prose rate.
    expect(Math.ceil(brokenProseWords / WORDS_PER_MINUTE)).toBe(5);
  });

  it('does not open a fence on a backtick info string, which the renderer does not (F22)', () => {
    // A backtick fence's info string may not contain a backtick: this line is a paragraph
    // to the renderer — measured on the built page, which emitted
    // `<p>``` <code>a</code> …</p>` — so the words below it are prose, not code.
    const body = ['``` `a`', words(1000)].join('\n');

    expect(proseWords(body)).toBe(1002);
    expect(readingTimeMinutes(body)).toBe(5);

    // The control that keeps the clause honest: a tilde fence has no such restriction, so
    // the same line written with tildes is a fence and its content is code.
    const tildes = ['~~~ `a`', words(1000), '~~~'].join('\n');

    expect(proseWords(tildes)).toBe(0);
  });

  it('keeps the three published badges at 3 / 4 / 3 minutes (F20 regression)', () => {
    // The rule must not change how an ordinary fence is read. These are the shipped
    // bodies, not a fixture, and the assertion is the minutes the helper returns — the
    // only figure that exercises its constants, so a test recomputing seconds from its own
    // copy of 220/700 could not catch an edited constant. The split below is a diagnostic
    // for the failure message, built from the exported constants for the same reason.
    const expected: Record<string, number> = {
      'dedupe-keys-that-survive-the-feed.mdx': 3,
      'make-bad-frontmatter-break-the-build.mdx': 4,
      'reading-time-is-a-documented-guess.mdx': 3,
    };

    for (const [file, minutes] of Object.entries(expected)) {
      const source = readFileSync(join(contentRoot, file), 'utf8');
      const body = source.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '');
      const prose = proseWords(body);
      const code = splitFencedCode(body)
        .code.trim()
        .split(/\s+/)
        .filter((word) => word.length > 0).length;
      const seconds = (prose / WORDS_PER_MINUTE) * 60 + (code / CODE_WORDS_PER_MINUTE) * 60;

      expect(
        readingTimeMinutes(body),
        `shipped badge: ${file.replace(/\.mdx$/, '')} — ${prose} prose + ${code} code = ${(
          seconds / 60
        ).toFixed(
          2,
        )} min at ${WORDS_PER_MINUTE}/${CODE_WORDS_PER_MINUTE} wpm, expected ${minutes}. Editing this article updates this number; it is not a sign the fence rule broke.`,
      ).toBe(minutes);
    }
  });

  it('pins the two declared rates, which no badge can (F20 fourth check, second half)', () => {
    // The rows above move only when a change shifts a whole minute — measured, 220 → 230
    // wpm leaves every shipped badge on the same integer — so a behavioural test cannot
    // see a small drift in the rate. These two lines fail on that edit. A deliberate rate
    // change updates this line and the docstring paragraph that explains the constant.
    expect(WORDS_PER_MINUTE).toBe(220);
    expect(CODE_WORDS_PER_MINUTE).toBe(700);
  });

  it('holds a published article to a plausible range, and a draft only to the ceiling', () => {
    // The floor catches a word or code count that is wrong — an article that reads as
    // 1 minute or 40. It cannot hold for a **draft**: a paragraph saved from the browser
    // editor is legitimately 1 minute, and P3-04 made that the ordinary way an entry
    // starts (the first run of this row failed on exactly such a draft). The ceiling
    // stays for every file: a runaway count is a bug in a draft too.
    expect(plausible(1, { draft: true })).toBe(true);
    expect(plausible(1, { draft: false })).toBe(false);
    expect(plausible(9, { draft: true })).toBe(false);
    expect(plausible(2, { draft: false })).toBe(true);
  });

  it('counts an article as published whatever the parser accepts as false (F63)', () => {
    // `draft: false` is not one spelling. YAML accepts `False` and `FALSE`, and a line
    // can carry a comment after the value; all of them parse to the boolean false, and
    // the schema accepts all of them, so each of these articles is published and has to
    // face the floor. A text-matching membership test (`/^draft:[ \t]*false[ \t]*$/m`)
    // counted only the first — measured on a planted 60-word article with `draft: False`:
    // `npx astro build` exit 0, `dist/blog/zz-short-published/` emitted, this suite 18
    // passed, the floor judging nothing.
    //
    // This row is the membership rule's own control, and it calls the same `draftOf` the
    // shipped-content row below calls — not a copy of it. Reverting `draftOf` to the text
    // match reds this table with no file planted, which is the check F63 asked for.
    const cases: [line: string, published: boolean][] = [
      ['draft: false', true],
      ['draft: False', true],
      ['draft: FALSE', true],
      ['draft: false  # published once edited', true],
      ['draft: true', false],
      ['draft: True', false],
    ];

    for (const [line, published] of cases) {
      expect(draftOf(`---\ntitle: 'A title'\n${line}\n---\n\nA body.\n`), line).toBe(!published);
    }

    // No key at all is a draft too — the schema defaults the flag to true — which is
    // F54's case, kept beside the spellings so one row cannot regress the other.
    expect(draftOf('---\ntitle: x\n---\n')).toBe(true);
  });

  it('gives every shipped article a plausible estimate', () => {
    // The real entries, not a fixture: an estimate that comes out at 40 minutes for a
    // normal article means the word or code counting is wrong.
    const files = readdirSync(contentRoot).filter((file) => file.endsWith('.mdx'));

    expect(files.length).toBeGreaterThanOrEqual(3);

    const rows = files.map((file) => {
      const source = readFileSync(join(contentRoot, file), 'utf8');
      const body = parseFrontmatter(source).content;

      return { draft: draftOf(source), file, minutes: readingTime({ body }).minutes };
    });

    // Without this, a collection of nothing but drafts would pass the loop below while
    // the floor — the half that catches a counting bug — judged no article at all. It
    // does not catch a partial exclusion (three of four counted is still green), which
    // is why the membership the count depends on has its own table above.
    expect(rows.filter((row) => !row.draft).length).toBeGreaterThanOrEqual(3);

    for (const { draft, file, minutes } of rows) {
      expect(plausible(minutes, { draft }), `${file} → ${minutes} min (draft: ${draft})`).toBe(
        true,
      );
    }
  });
});
