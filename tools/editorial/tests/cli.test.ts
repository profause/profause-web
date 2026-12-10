import { describe, expect, it } from 'vitest';
import { USAGE, main, parseCommand } from '../src/cli.js';

/**
 * The command layer, with no emulator and no SDK: every refusal a person can hit while
 * typing is a unit row here, and `main` is driven through an injected `Io` so a refusal's
 * sentence and exit code are both asserted rather than printed by the reporter.
 */

function fail(argv: readonly string[]): string {
  try {
    parseCommand(argv);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error(`expected ${JSON.stringify(argv)} to be refused`);
}

describe('parseCommand', () => {
  it('defaults list to every status, and narrows on --status', () => {
    expect(parseCommand(['list'])).toEqual({ kind: 'list' });
    expect(parseCommand(['list', '--status', 'pending_review'])).toEqual({
      kind: 'list',
      status: 'pending_review',
    });
  });

  it('refuses a status outside the contract, quoting what it read', () => {
    expect(fail(['list', '--status', 'published '])).toMatch(
      /--status must be one of pending_review, approved, rejected, published; got "published "/,
    );
  });

  it('refuses an unknown command and an unknown option, naming each', () => {
    expect(fail(['publish!'])).toMatch(/unknown command "publish!"/);
    expect(fail(['show', 'x', '--quiet'])).toBe('unknown option --quiet');
  });

  it('refuses a flag with no value', () => {
    expect(fail(['publish', 'abc', '--slug'])).toBe('--slug needs a value');
    expect(fail(['list', '--status'])).toBe('--status needs a value');
  });

  it('refuses an argument count it cannot act on', () => {
    expect(fail(['show'])).toBe('expected one news id');
    expect(fail(['list', 'extra'])).toBe('expected no arguments');
    expect(fail(['cover', 'abc'])).toBe('expected a news id and a file');
  });

  it('refuses reject without a note, and a note longer than any review note should be', () => {
    expect(fail(['reject', 'abc'])).toBe('reject needs --note');
    expect(fail(['reject', 'abc', '--note', 'x'.repeat(2001)])).toMatch(/at most 2000 characters/);
    expect(parseCommand(['reject', 'abc', '--note', 'spam'])).toEqual({
      kind: 'reject',
      id: 'abc',
      note: 'spam',
    });
  });

  it('refuses publish without a slug — the contract sentence, not an SDK error later', () => {
    expect(fail(['publish', 'abc'])).toBe('publish needs --slug');
    expect(fail(['publish', 'abc', '--slug', '  '])).toBe('publish needs --slug');
    expect(parseCommand(['publish', 'abc', '--slug', 'a-post'])).toEqual({
      kind: 'publish',
      id: 'abc',
      slug: 'a-post',
    });
  });

  it('refuses an edit with nothing to change, and names the flags that would change something', () => {
    expect(fail(['edit', 'abc'])).toBe(
      'edit needs at least one of --summary, --tags, --category or --cover-image',
    );
  });

  it('parses an edit into the fields it was given, and refuses each malformed value', () => {
    expect(
      parseCommand([
        'edit',
        'abc',
        '--summary',
        'Short',
        '--tags',
        'a, b',
        '--category',
        'backend',
      ]),
    ).toEqual({
      kind: 'edit',
      id: 'abc',
      edits: { summary: 'Short', tags: ['a', 'b'], category: 'backend' },
    });

    expect(fail(['edit', 'abc', '--tags', ' , '])).toMatch(/--tags must list at least one tag/);
    expect(fail(['edit', 'abc', '--category', 'nope'])).toMatch(
      /--category must be one of backend/,
    );
    expect(fail(['edit', 'abc', '--summary', 'x'.repeat(501)])).toMatch(/--summary must be 1–500/);
    // The contract's own narrowing, by name — not a second copy of the rule.
    expect(fail(['edit', 'abc', '--cover-image', '//host/a.webp'])).toMatch(/site-relative path/);
  });

  it('refuses an option given twice rather than silently taking one', () => {
    expect(fail(['publish', 'abc', '--slug', 'a', '--slug', 'b'])).toBe('--slug may be given once');
  });

  it('parses the sources subcommands, including repeated --category', () => {
    expect(parseCommand(['sources', 'list'])).toEqual({ kind: 'sources-list' });
    expect(parseCommand(['sources', 'disable', 'feed-1'])).toEqual({
      kind: 'sources-disable',
      id: 'feed-1',
    });
    expect(
      parseCommand([
        'sources',
        'add',
        '--name',
        'Example',
        '--feed-url',
        'https://example.test/rss',
        '--category',
        'backend',
        '--category',
        'ai-ml',
      ]),
    ).toEqual({
      kind: 'sources-add',
      name: 'Example',
      feedUrl: 'https://example.test/rss',
      categories: ['backend', 'ai-ml'],
    });
    expect(fail(['sources', 'add', '--name', 'E', '--feed-url', 'https://e.test/rss'])).toBe(
      'sources add needs at least one --category',
    );
    expect(fail(['sources', 'flip'])).toMatch(/unknown sources subcommand "flip"/);
    expect(fail(['sources'])).toMatch(/sources needs a subcommand/);
  });
});

describe('main', () => {
  function io() {
    const out: string[] = [];
    const err: string[] = [];
    return {
      out,
      err,
      io: { out: (line: string) => out.push(line), err: (line: string) => err.push(line) },
    };
  }

  it('prints the usage and exits 0 for --help, a bare invocation and help, before any environment', async () => {
    for (const argv of [['--help'], [], ['help']]) {
      const sink = io();
      await expect(main(argv, {}, { io: sink.io })).resolves.toBe(0);
      expect(sink.out.join('\n')).toBe(USAGE);
      expect(sink.err).toEqual([]);
    }
  });

  it('names a command and its flags in the usage, so a wrapper that ate the arguments is visible', () => {
    expect(USAGE).toContain('publish <id> --slug <slug>');
    expect(USAGE).toContain('sources list | enable <id>');
  });

  it('refuses a run with no EDITORIAL_OPERATOR, naming the variable and exiting non-zero', async () => {
    const sink = io();
    await expect(main(['list'], {}, { io: sink.io })).resolves.toBe(1);
    expect(sink.err.join('\n')).toMatch(/error: EDITORIAL_OPERATOR is not set/);
    expect(sink.out).toEqual([]);
  });

  it('refuses publish without a slug before it looks at the environment at all', async () => {
    const sink = io();
    await expect(main(['publish', 'abc'], {}, { io: sink.io })).resolves.toBe(1);
    expect(sink.err.join('\n')).toBe('error: publish needs --slug');
  });
});
