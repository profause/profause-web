import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { main } from '../../src/cli.js';
import { listEvents, readItem } from '../../src/repository.js';
import { cleanup, firestore, reset, seedItem, services, sink } from './harness.js';

/**
 * The refusals, driven through `main` so the exit code and the sentence on stderr are both
 * asserted — "exits non-zero naming the reason" is a claim about the process, not about the
 * exception a function threw. Each row also asserts that nothing was written: a refusal that
 * still appends an event is the unattributed-history defect these rows exist to prevent.
 */

const HERE = (): typeof services => services;

describe('refusals that name their reason, and write nothing', () => {
  beforeEach(reset);
  afterAll(cleanup);

  it('refuses publish from pending_review, naming the transition', async () => {
    await seedItem('refuse-publish', { status: 'pending_review' });
    const io = sink();

    const code = await main(['publish', 'refuse-publish', '--slug', 'a-post'], process.env, {
      io,
      services: HERE,
    });

    expect(code).toBe(1);
    expect(io.errLines.join('\n')).toMatch(/error: cannot publish an item in "pending_review"/);
    expect(io.outLines).toEqual([]);
    expect((await readItem(firestore, 'refuse-publish')).status).toBe('pending_review');
    expect(await listEvents(firestore, 'refuse-publish')).toEqual([]);
  });

  it('refuses publish without a slug, naming the slug', async () => {
    await seedItem('refuse-slug', { status: 'approved' });
    const io = sink();

    const code = await main(['publish', 'refuse-slug'], process.env, { io, services: HERE });

    expect(code).toBe(1);
    expect(io.errLines.join('\n')).toBe('error: publish needs --slug');
    expect((await readItem(firestore, 'refuse-slug')).status).toBe('approved');
    expect(await listEvents(firestore, 'refuse-slug')).toEqual([]);
  });

  it('writes the note when reject is given one', async () => {
    await seedItem('reject-with-note', { status: 'pending_review' });
    const io = sink();

    const code = await main(
      ['reject', 'reject-with-note', '--note', 'Duplicates the post from Tuesday.'],
      process.env,
      { io, services: HERE },
    );

    expect(code).toBe(0);
    expect(io.errLines.join('\n')).toContain('editorial: emulator:');
    const events = await listEvents(firestore, 'reject-with-note');
    expect(events).toHaveLength(1);
    expect(events[0]?.action).toBe('reject');
    expect(events[0]?.note).toBe('Duplicates the post from Tuesday.');
    expect(events[0]?.via).toBe('editorial-cli');
    expect((await readItem(firestore, 'reject-with-note')).status).toBe('rejected');
  });

  it('refuses a run with EDITORIAL_OPERATOR unset, and writes no unattributed event', async () => {
    await seedItem('refuse-operator', { status: 'pending_review' });
    const source: Record<string, string | undefined> = { ...process.env };
    delete source.EDITORIAL_OPERATOR;
    const io = sink();

    const code = await main(['approve', 'refuse-operator'], source, { io, services: HERE });

    expect(code).toBe(1);
    expect(io.errLines.join('\n')).toMatch(/error: EDITORIAL_OPERATOR is not set/);
    expect((await readItem(firestore, 'refuse-operator')).status).toBe('pending_review');
    expect(await listEvents(firestore, 'refuse-operator')).toEqual([]);
  });
});
