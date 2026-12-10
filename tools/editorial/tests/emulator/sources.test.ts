import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { execute } from '../../src/cli.js';
import { SOURCES, listSources, readItem } from '../../src/repository.js';
import { cleanup, clock, context, firestore, reset, seedItem } from './harness.js';

/**
 * The two commands the review path uses around the item itself: `sources` (seed a feed,
 * list it, turn it off) and `show` (one item with its event history). Neither writes a
 * `ReviewEvent` — the event log is about news items — so the rows assert the documents,
 * not a history.
 */

describe('sources and show, against the emulator', () => {
  beforeEach(reset);
  afterAll(cleanup);

  it('adds a source, lists it, and disables it without touching a news item', async () => {
    const { context: ctx, lines } = context(clock());

    await execute(
      {
        kind: 'sources-add',
        name: 'Example Engineering',
        feedUrl: 'https://example.test/feed.xml',
        categories: ['backend', 'devops'],
      },
      ctx,
    );

    const sources = await listSources(firestore);
    expect(sources).toHaveLength(1);
    const source = sources[0];
    expect(source?.name).toBe('Example Engineering');
    expect(source?.enabled).toBe(true);
    expect(source?.categories).toEqual(['backend', 'devops']);

    await execute({ kind: 'sources-disable', id: source?.id ?? '' }, ctx);
    expect((await listSources(firestore))[0]?.enabled).toBe(false);

    const written = await firestore.collection(SOURCES).get();
    expect(written.size).toBe(1);
    expect(lines.join('\n')).toContain('disabled');

    // A source is not an item: nothing about it is a review event.
    expect((await firestore.collection('reviewEvents').get()).size).toBe(0);
  });

  it('refuses a source whose feed URL is not http(s), naming the contract field', async () => {
    const { context: ctx } = context(clock());
    await expect(
      execute(
        {
          kind: 'sources-add',
          name: 'Not a feed',
          feedUrl: 'javascript:alert(1)',
          categories: ['other'],
        },
        ctx,
      ),
    ).rejects.toThrow(/the source is not valid: feedUrl/);
    expect(await listSources(firestore)).toEqual([]);
  });

  it('shows one item with its review events, and only that item', async () => {
    await seedItem('show-me', { status: 'pending_review' });
    await seedItem('not-showed', { status: 'pending_review' });
    const { context: ctx, lines } = context(clock());
    await execute({ kind: 'approve', id: 'show-me' }, ctx);

    lines.length = 0;
    await execute({ kind: 'show', id: 'show-me' }, ctx);

    const payload = JSON.parse(lines.join('\n')) as {
      item: { id: string; status: string };
      events: Array<{ action: string }>;
      eventCollection: string;
    };
    expect(payload.item.id).toBe('show-me');
    expect(payload.item.status).toBe('approved');
    expect(payload.events.map((event) => event.action)).toEqual(['approve']);
    expect(payload.eventCollection).toBe('reviewEvents');

    const other = await readItem(firestore, 'not-showed');
    expect(other.status).toBe('pending_review');
  });
});
