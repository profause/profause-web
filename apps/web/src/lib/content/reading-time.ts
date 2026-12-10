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
 * A fenced code block: ``` or ~~~, both of which MDX renders as code. A four-space
 * indented code block and an unclosed fence are counted as prose — this measures an
 * article for a badge, it is not a Markdown parser, and guessing would put a number
 * on the page that the source does not support.
 */
const FENCED_CODE = /^(?:```|~~~)[\s\S]*?^(?:```|~~~)/gm;

function countWords(text: string): number {
  const words = text.trim().split(/\s+/).filter((word) => word.length > 0);

  return words.length;
}

/** Estimated minutes to read a body; `1` for an empty or missing body. */
export function readingTimeMinutes(body?: string | undefined): number {
  if (body === undefined) return 1;

  const codeBlocks = body.match(FENCED_CODE) ?? [];
  const codeWords = codeBlocks.reduce((total, block) => total + countWords(block), 0);
  const proseWords = countWords(body.replace(FENCED_CODE, ' '));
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
