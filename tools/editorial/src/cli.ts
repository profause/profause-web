import {
  coverImageSchema,
  newsCategories,
  newsCategorySchema,
  newsStatuses,
  newsStatusSchema,
  type NewsCategory,
  type NewsStatus,
} from '@profause-web/shared';
import { createServices, type EditorialServices } from './admin.js';
import { coverImageRef } from './cover.js';
import { readCoverFile, uploadCover } from './cover-upload.js';
import type { EditorialTarget } from './env.js';
import { parseEditorialEnv } from './env.js';
import { describeEvent } from './events.js';
import type { Operator } from './operator.js';
import {
  REVIEW_EVENTS,
  addSource,
  applyAction,
  listByStatus,
  listEvents,
  listSources,
  readItem,
  setSourceEnabled,
} from './repository.js';

/**
 * The CLI: argument parsing and the one place a refusal becomes an exit code.
 *
 * Parsing is pure and separate from execution so that every refusal below is a unit test
 * with no emulator in it. Execution takes a context rather than reading `process.env`
 * itself, which is what lets the emulator suite drive the same code a person does.
 */

export class UsageError extends Error {
  override name = 'UsageError';
}

export type Command =
  | { kind: 'list'; status?: NewsStatus | undefined }
  | { kind: 'show'; id: string }
  | { kind: 'approve'; id: string }
  | { kind: 'reject'; id: string; note: string }
  | { kind: 'publish'; id: string; slug: string }
  | { kind: 'unpublish'; id: string }
  | {
      kind: 'edit';
      id: string;
      edits: { summary?: string; tags?: string[]; category?: NewsCategory; coverImage?: string };
    }
  | { kind: 'cover'; id: string; file: string }
  | { kind: 'sources-list' }
  | { kind: 'sources-enable' | 'sources-disable'; id: string }
  | { kind: 'sources-add'; name: string; feedUrl: string; categories: NewsCategory[] };

const COMMAND_NAMES = [
  'list',
  'show',
  'approve',
  'reject',
  'publish',
  'unpublish',
  'edit',
  'cover',
  'sources',
] as const;

interface ParsedArgs {
  positionals: string[];
  flags: Map<string, string[]>;
}

function parseArgs(args: readonly string[], allowed: readonly string[]): ParsedArgs {
  const positionals: string[] = [];
  const flags = new Map<string, string[]>();

  for (let index = 0; index < args.length; index += 1) {
    const token = args[index] as string;
    if (!token.startsWith('--')) {
      positionals.push(token);
      continue;
    }

    const name = token.slice(2);
    if (!allowed.includes(name)) {
      throw new UsageError(`unknown option --${name}`);
    }
    const value = args[index + 1];
    if (value === undefined || value.startsWith('--')) {
      throw new UsageError(`--${name} needs a value`);
    }
    index += 1;
    flags.set(name, [...(flags.get(name) ?? []), value]);
  }

  return { positionals, flags };
}

function one(parsed: ParsedArgs, name: string): string | undefined {
  const values = parsed.flags.get(name);
  if (values !== undefined && values.length > 1) {
    throw new UsageError(`--${name} may be given once`);
  }
  return values?.[0];
}

function required(parsed: ParsedArgs, name: string, what: string): string {
  const value = one(parsed, name);
  if (value === undefined || value.trim() === '') {
    throw new UsageError(`${what} needs --${name}`);
  }
  return value;
}

function onlyPositionals(parsed: ParsedArgs, count: number, usage: string): void {
  if (parsed.positionals.length !== count) {
    throw new UsageError(`expected ${usage}`);
  }
}

function status(value: string): NewsStatus {
  const parsed = newsStatusSchema.safeParse(value);
  if (!parsed.success) {
    throw new UsageError(
      `--status must be one of ${newsStatuses.join(', ')}; got ${JSON.stringify(value)}`,
    );
  }
  return parsed.data;
}

export function parseCommand(argv: readonly string[]): Command {
  const [name, ...rest] = argv;
  if (name === undefined) {
    throw new UsageError(`expected a command: ${COMMAND_NAMES.join(', ')}`);
  }
  if (!(COMMAND_NAMES as readonly string[]).includes(name)) {
    throw new UsageError(
      `unknown command ${JSON.stringify(name)}; expected one of ${COMMAND_NAMES.join(', ')}`,
    );
  }

  switch (name) {
    case 'list': {
      const parsed = parseArgs(rest, ['status']);
      onlyPositionals(parsed, 0, 'no arguments');
      const value = one(parsed, 'status');
      return value === undefined ? { kind: 'list' } : { kind: 'list', status: status(value) };
    }
    case 'show': {
      const parsed = parseArgs(rest, []);
      onlyPositionals(parsed, 1, 'one news id');
      return { kind: 'show', id: parsed.positionals[0] as string };
    }
    case 'approve': {
      const parsed = parseArgs(rest, []);
      onlyPositionals(parsed, 1, 'one news id');
      return { kind: 'approve', id: parsed.positionals[0] as string };
    }
    case 'reject': {
      const parsed = parseArgs(rest, ['note']);
      onlyPositionals(parsed, 1, 'one news id');
      const note = required(parsed, 'note', 'reject');
      if (note.length > 2000) {
        throw new UsageError('--note may be at most 2000 characters');
      }
      return { kind: 'reject', id: parsed.positionals[0] as string, note };
    }
    case 'publish': {
      const parsed = parseArgs(rest, ['slug']);
      onlyPositionals(parsed, 1, 'one news id');
      return {
        kind: 'publish',
        id: parsed.positionals[0] as string,
        slug: required(parsed, 'slug', 'publish'),
      };
    }
    case 'unpublish': {
      const parsed = parseArgs(rest, []);
      onlyPositionals(parsed, 1, 'one news id');
      return { kind: 'unpublish', id: parsed.positionals[0] as string };
    }
    case 'edit': {
      const parsed = parseArgs(rest, ['summary', 'tags', 'category', 'cover-image']);
      onlyPositionals(parsed, 1, 'one news id');
      const id = parsed.positionals[0] as string;

      const edits: Extract<Command, { kind: 'edit' }>['edits'] = {};
      const summary = one(parsed, 'summary');
      if (summary !== undefined) {
        if (summary.trim() === '' || summary.length > 500) {
          throw new UsageError('--summary must be 1–500 characters');
        }
        edits.summary = summary;
      }
      const tags = one(parsed, 'tags');
      if (tags !== undefined) {
        const values = tags
          .split(',')
          .map((tag) => tag.trim())
          .filter((tag) => tag !== '');
        if (values.length === 0) {
          throw new UsageError('--tags must list at least one tag, comma separated');
        }
        edits.tags = values;
      }
      const category = one(parsed, 'category');
      if (category !== undefined) {
        const parsedCategory = newsCategorySchema.safeParse(category);
        if (!parsedCategory.success) {
          throw new UsageError(
            `--category must be one of ${newsCategories.join(', ')}; got ${JSON.stringify(category)}`,
          );
        }
        edits.category = parsedCategory.data;
      }
      const coverImage = one(parsed, 'cover-image');
      if (coverImage !== undefined) {
        // The contract's own sentence, by name: this is F17's one remaining consumer.
        const parsedRef = coverImageSchema.safeParse(coverImage);
        if (!parsedRef.success) {
          throw new UsageError(
            `--cover-image ${parsedRef.error.issues.map((issue) => issue.message).join('; ')}`,
          );
        }
        edits.coverImage = parsedRef.data;
      }

      if (Object.keys(edits).length === 0) {
        throw new UsageError(
          'edit needs at least one of --summary, --tags, --category or --cover-image',
        );
      }
      return { kind: 'edit', id, edits };
    }
    case 'cover': {
      const parsed = parseArgs(rest, []);
      onlyPositionals(parsed, 2, 'a news id and a file');
      return {
        kind: 'cover',
        id: parsed.positionals[0] as string,
        file: parsed.positionals[1] as string,
      };
    }
    case 'sources': {
      const [sub, ...sourceArgs] = rest;
      if (sub === undefined) {
        throw new UsageError('sources needs a subcommand: list, enable, disable, add');
      }
      if (sub === 'list') {
        const parsed = parseArgs(sourceArgs, []);
        onlyPositionals(parsed, 0, 'no arguments');
        return { kind: 'sources-list' };
      }
      if (sub === 'enable' || sub === 'disable') {
        const parsed = parseArgs(sourceArgs, []);
        onlyPositionals(parsed, 1, `one source id`);
        return {
          kind: sub === 'enable' ? 'sources-enable' : 'sources-disable',
          id: parsed.positionals[0] as string,
        };
      }
      if (sub === 'add') {
        const parsed = parseArgs(sourceArgs, ['name', 'feed-url', 'category']);
        onlyPositionals(parsed, 0, 'no arguments');
        const categories = (parsed.flags.get('category') ?? []).map((value) => {
          const parsedCategory = newsCategorySchema.safeParse(value);
          if (!parsedCategory.success) {
            throw new UsageError(
              `--category must be one of ${newsCategories.join(', ')}; got ${JSON.stringify(value)}`,
            );
          }
          return parsedCategory.data;
        });
        if (categories.length === 0) {
          throw new UsageError('sources add needs at least one --category');
        }
        return {
          kind: 'sources-add',
          name: required(parsed, 'name', 'sources add'),
          feedUrl: required(parsed, 'feed-url', 'sources add'),
          categories,
        };
      }
      throw new UsageError(
        `unknown sources subcommand ${JSON.stringify(sub)}; expected list, enable, disable or add`,
      );
    }
    default: {
      // Exhaustive: the switch covers every name in COMMAND_NAMES.
      throw new UsageError(`unhandled command ${String(name)}`);
    }
  }
}

export interface Context {
  services: EditorialServices;
  target: EditorialTarget;
  operator: Operator;
  /** ISO 8601 with an offset; one injectable source of "now" for the whole run. */
  now: () => string;
  write: (line: string) => void;
}

function actionLine(result: Awaited<ReturnType<typeof applyAction>>): string {
  return describeEvent(result.event, result.before.status, result.item.status);
}

export async function execute(command: Command, context: Context): Promise<void> {
  const { services, operator, now, write } = context;
  const db = services.firestore;

  switch (command.kind) {
    case 'list': {
      const items =
        command.status === undefined
          ? (await Promise.all(newsStatuses.map((s) => listByStatus(db, s)))).flat()
          : await listByStatus(db, command.status);
      for (const item of items) {
        write(`${item.id}\t${item.status}\t${item.publishedAt}\t${item.title}`);
      }
      // A row count, so "nothing matched" is visible rather than an empty screen.
      write(`${items.length} item(s)`);
      return;
    }
    case 'show': {
      const item = await readItem(db, command.id);
      const events = await listEvents(db, command.id);
      write(JSON.stringify({ item, events, eventCollection: REVIEW_EVENTS }, null, 2));
      return;
    }
    case 'approve':
    case 'reject':
    case 'publish':
    case 'unpublish': {
      const result = await applyAction(db, {
        action: command.kind,
        id: command.id,
        operator,
        at: now(),
        ...(command.kind === 'reject' ? { note: command.note } : {}),
        ...(command.kind === 'publish' ? { slug: command.slug } : {}),
      });
      write(actionLine(result));
      return;
    }
    case 'edit': {
      const result = await applyAction(db, {
        action: 'edit',
        id: command.id,
        operator,
        at: now(),
        edits: command.edits,
      });
      write(actionLine(result));
      return;
    }
    case 'cover': {
      const file = await readCoverFile(command.file);
      const uploaded = await uploadCover({
        services,
        target: context.target,
        id: command.id,
        file,
      });
      const result = await applyAction(db, {
        action: 'edit',
        id: command.id,
        operator,
        at: now(),
        edits: { coverImage: coverImageRef(uploaded.url) },
      });
      write(`${actionLine(result)}\tuploaded ${uploaded.path}`);
      return;
    }
    case 'sources-list': {
      const sources = await listSources(db);
      for (const source of sources) {
        write(
          `${source.id}\t${source.enabled ? 'enabled' : 'disabled'}\t${source.name}\t${source.feedUrl}`,
        );
      }
      write(`${sources.length} source(s)`);
      return;
    }
    case 'sources-enable':
    case 'sources-disable': {
      const source = await setSourceEnabled(db, command.id, command.kind === 'sources-enable');
      write(`${source.id}\t${source.enabled ? 'enabled' : 'disabled'}\t${source.name}`);
      return;
    }
    case 'sources-add': {
      const source = await addSource(db, command);
      write(`${source.id}\t${source.name}\t${source.feedUrl}`);
      return;
    }
    default: {
      throw new UsageError('unhandled command');
    }
  }
}

export interface Io {
  out: (line: string) => void;
  err: (line: string) => void;
}

/**
 * Printed for `--help`, `help` and a bare invocation. A bare invocation exits 0 with this
 * text on purpose: `npm run editorial` is the root command a person reaches for first, and
 * answering it with a usage error would make the workspace look broken rather than empty.
 * The commands here are the witness a wrapper check asserts on — npm's own help exits 0 too,
 * so "exit 0" proves nothing about whether the arguments ever reached this program.
 */
export const USAGE = `Usage: editorial <command> [options]

Commands:
  list [--status <status>]        news items, newest published first; all statuses when omitted
  show <id>                       one item and its review events, as JSON
  approve <id>                    pending_review → approved
  reject <id> --note <text>       pending_review or approved → rejected, recording the note
  publish <id> --slug <slug>      approved → published; sets slug and publishedAt
  unpublish <id>                  published → approved
  edit <id> [--summary <text>] [--tags a,b] [--category <category>] [--cover-image <ref>]
  cover <id> <file>               upload png/jpeg/gif/webp/avif (max 5 MB) and record its URL
  sources list | enable <id> | disable <id> | add --name <name> --feed-url <url> --category <c>

From the repository root: npm run editorial -- <command> [options]. That double dash is not optional:
without it npm reads a flag such as --status itself and passes the rest as positionals.

Targets: both FIRESTORE_EMULATOR_HOST and FIREBASE_STORAGE_EMULATOR_HOST with a demo- project,
or FIREBASE_SERVICE_ACCOUNT_JSON. The operator is EDITORIAL_OPERATOR="name <email>".
Every state change appends a ReviewEvent; nothing updates or deletes one.`;

const HELP_TOKENS = ['--help', '-h', 'help'];

/**
 * What `main` may be handed instead of the real world. The emulator suite passes the app it
 * already initialised, because a process may hold exactly one Admin SDK app and a second
 * `createServices` is a bug worth refusing (see `admin.ts`).
 */
export interface MainOptions {
  io?: Io;
  services?: (target: EditorialTarget) => EditorialServices;
}

/** The process entry point. Returns the exit code; every refusal is a sentence on stderr. */
export async function main(
  argv: readonly string[],
  source: Record<string, string | undefined>,
  options: MainOptions = {},
): Promise<number> {
  const io: Io = options.io ?? {
    out: (line) => process.stdout.write(`${line}\n`),
    err: (line) => process.stderr.write(`${line}\n`),
  };
  const makeServices = options.services ?? createServices;
  try {
    const first = argv[0];
    // Before the environment: "how do I run this?" must not require a service account.
    if (first === undefined || HELP_TOKENS.includes(first)) {
      io.out(USAGE);
      return 0;
    }
    const command = parseCommand(argv);
    const { operator, target } = parseEditorialEnv(source);
    const services = makeServices(target);
    io.err(`editorial: ${target.describe}`);
    await execute(command, {
      services,
      target,
      operator,
      now: () => new Date().toISOString(),
      write: io.out,
    });
    return 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    io.err(`error: ${message}`);
    return 1;
  }
}

// The package's `bin` points at dist/cli.js; importing this module must not run anything.
if (process.argv[1]?.endsWith('cli.js') === true) {
  const code = await main(process.argv.slice(2), process.env);
  process.exitCode = code;
}
