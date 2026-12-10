import type { BlogEntryLike } from './types';

/**
 * Reading time, computed at build time from the MDX body.
 *
 * Three things are decided here rather than in the prose, because a number nobody
 * can point at is a number nobody can change:
 *
 * - **220 words per minute** for prose. Anything between 180 and 250 is defensible;
 *   the value matters less than it being written down once.
 * - **700 words per minute** for fenced code. A 40-line block is not 300 words of
 *   reading, it is a scroll plus whatever the reader spends understanding it;
 *   counting it as prose overstates every technical article.
 * - **Round up, floor of 1 minute.** A badge that reads "0 min read" is a bug.
 *
 * The result is an estimate. It is an estimate with a named constant and a fixed
 * behaviour, which is the most a reading-time badge can honestly claim.
 */
export const WORDS_PER_MINUTE = 220;
export const CODE_WORDS_PER_MINUTE = 700;

// Known limit, stated rather than measured wrongly: both constants count
// whitespace-separated words, so CJK prose has almost no separators and a 2,000-
// character Japanese article reads as "1 min". The site's content is English and a
// fabricated CJK rate would be worse than a documented one; changing the constant is
// the fix if that stops being true.

/**
 * The line that can open a fence: optional indentation, then three or more backticks or
 * tildes, then an optional info string. Group 1 is the fence run, group 2 the rest of the
 * line — which a *closing* fence must leave empty.
 */
const OPENS_FENCE = /^[ \t]*(`{3,}|~{3,})(.*)$/;

interface OpenFence {
  char: string;
  length: number;
}

/**
 * Split a body into its prose and its fenced code, deciding fences the way the renderer
 * does rather than with one paired pattern.
 *
 * The rule, and the reason a regex is the wrong instrument: an opener closes on a line
 * carrying the **same character**, **at least as long**, and **nothing after it but
 * whitespace**; if no line qualifies, the block runs to the end of the document. A single
 * pattern with a backreference gets the first clause and loses the third; the
 * character-class pair this module used before (`^(?:```|~~~)…^(?:```|~~~)`) got all
 * three wrong. Measured on a 1000-word probe, four shapes counted code as prose at 220
 * wpm instead of 700:
 *
 * - a `~~~` line *inside* a backtick block closed it, so the rest of the listing spilled
 *   into the prose count (the renderer keeps it in the same `<pre>`: a tilde fence does
 *   not close a backtick fence);
 * - a four-backtick block, whose three-backtick lines are content, paired with the nested
 *   fence and spilled the same way;
 * - a fence indented inside a list item was not a fence at all, so it was never found;
 * - an unclosed fence stopped being code at the last line rather than running on.
 *
 * The three clauses are separate for a reason: each one is pinned by a row in
 * `reading-time.test.ts` and by the control that removes it, so a future "simplification"
 * into one pattern fails a named test instead of quietly moving a badge.
 *
 * One shape stays out of scope and one is out of reach: a four-space indented code block
 * is prose to this counter, and a fence inside a blockquote (`> ```) is not seen, because
 * its line starts with `>`. This is not a Markdown parser — but it follows the renderer's
 * fence rules, so the badge describes the document a reader actually gets.
 */
export function splitFencedCode(body: string): { prose: string; code: string } {
  const prose: string[] = [];
  const code: string[] = [];
  let open: OpenFence | undefined;

  for (const line of body.split('\n')) {
    const fence = OPENS_FENCE.exec(line);
    const run = fence?.[1];
    const rest = fence?.[2] ?? '';

    if (open === undefined) {
      if (run === undefined) {
        prose.push(line);
        continue;
      }

      open = { char: run.charAt(0), length: run.length };
      code.push(line);
      continue;
    }

    code.push(line);

    // The three clauses, in the order they can fail: same character, at least as long,
    // and nothing after the fence on the line.
    if (run !== undefined && run.charAt(0) === open.char && run.length >= open.length && rest.trim() === '') {
      open = undefined;
    }
  }

  return { prose: prose.join('\n'), code: code.join('\n') };
}

function countWords(text: string): number {
  const words = text.trim().split(/\s+/).filter((word) => word.length > 0);

  return words.length;
}

/** Estimated minutes to read a body; `1` for an empty or missing body. */
export function readingTimeMinutes(body?: string | undefined): number {
  if (body === undefined) return 1;

  const { prose, code } = splitFencedCode(body);
  const codeWords = countWords(code);
  const proseWords = countWords(prose);
  const seconds = (proseWords / WORDS_PER_MINUTE) * 60 + (codeWords / CODE_WORDS_PER_MINUTE) * 60;

  return Math.max(1, Math.ceil(seconds / 60));
}

/** The badge text; the only place the wording lives. */
export function readingTimeLabel(minutes: number): string {
  return `${minutes} min read`;
}

/**
 * Reading time for an entry. Both the index card and the article header call this,
 * so they cannot disagree.
 */
export function readingTime(entry: Pick<BlogEntryLike, 'body'>): {
  minutes: number;
  label: string;
} {
  const minutes = readingTimeMinutes(entry.body);

  return { minutes, label: readingTimeLabel(minutes) };
}
