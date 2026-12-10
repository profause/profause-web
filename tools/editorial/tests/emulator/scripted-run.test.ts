import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newsItemSchema } from '@profause-web/shared';
import { execute } from '../../src/cli.js';
import { describeEvent } from '../../src/events.js';
import { NEWS, REVIEW_EVENTS, listEvents, readItem } from '../../src/repository.js';
import { cleanup, clock, context, firestore, operator, reset, seedItem } from './harness.js';

/**
 * The scripted run the AC names: one seeded item, `pending_review → approved → published`,
 * driven through the command layer a person drives, asserting the document, the slug,
 * `publishedAt` and three review events in order — each carrying `via: "editorial-cli"`.
 *
 * The third event is the `edit` between approval and publication: it is the only way to
 * reach `published` with three events, and it is a real step (`edit` is allowed on any item
 * and must not disturb the status it was approved into).
 */

describe('a scripted review run', () => {
  const id = 'scripted-run';

  beforeAll(async () => {
    await reset();
    await seedItem(id, { status: 'pending_review' });
  });
  afterAll(cleanup);

  it('takes one item from pending_review to published, with three events in order', async () => {
    const seeded = await readItem(firestore, id);
    expect(seeded.status).toBe('pending_review');
    expect(seeded.slug).toBeUndefined();

    const { context: ctx, lines } = context(clock('2026-12-10T10:00:00.000Z'));

    await execute({ kind: 'approve', id }, ctx);
    expect((await readItem(firestore, id)).status).toBe('approved');

    await execute({ kind: 'edit', id, edits: { summary: 'Reviewed and summarised.' } }, ctx);
    expect((await readItem(firestore, id)).status).toBe('approved');

    await execute({ kind: 'publish', id, slug: 'a-scripted-post' }, ctx);

    const item = newsItemSchema.parse((await firestore.collection(NEWS).doc(id).get()).data());
    expect(item.status).toBe('published');
    expect(item.slug).toBe('a-scripted-post');
    // The clock advances a minute per call, so the third call's time is the published time.
    expect(item.publishedAt).toBe('2026-12-10T10:02:00.000Z');
    expect(item.summary).toBe('Reviewed and summarised.');
    expect(item.reviewedBy).toBe(operator.name);
    expect(item.reviewedAt).toBe('2026-12-10T10:02:00.000Z');
    expect(item.updatedAt).toBe('2026-12-10T10:02:00.000Z');

    const events = await listEvents(firestore, id);
    expect(events.map((event) => event.action)).toEqual(['approve', 'edit', 'publish']);

    const transitions = ['pending_review', 'approved', 'approved'] as const;
    const targets = ['approved', 'approved', 'published'] as const;
    events.forEach((event, index) => {
      console.log(`  ${describeEvent(event, transitions[index] ?? '', targets[index] ?? '')}`);
    });

    // The row that pins `via`: it is optional in the contract, so nothing else requires it.
    expect(events.map((event) => event.via)).toEqual([
      'editorial-cli',
      'editorial-cli',
      'editorial-cli',
    ]);
    expect(events.map((event) => event.actorEmail)).toEqual([
      operator.email,
      operator.email,
      operator.email,
    ]);

    // `at` is the injected clock, and the events are stored in that order.
    expect(events.map((event) => event.at)).toEqual([
      '2026-12-10T10:00:00.000Z',
      '2026-12-10T10:01:00.000Z',
      '2026-12-10T10:02:00.000Z',
    ]);

    expect(Object.keys(events[0]?.changes ?? {})).toContain('status');
    expect(Object.keys(events[1]?.changes ?? {})).toContain('summary');
    expect(Object.keys(events[2]?.changes ?? {})).toEqual(
      expect.arrayContaining(['status', 'slug', 'publishedAt']),
    );

    // The command layer's own output names each event, so a failing row is readable.
    expect(lines).toHaveLength(3);
    for (const line of lines) expect(line).toContain('via editorial-cli');
  });

  it('appends one new event per action and never rewrites an earlier one', async () => {
    const before = await listEvents(firestore, id);
    const ids = before.map((event) => event.id);
    const { context: ctx } = context(clock('2026-12-11T09:00:00.000Z'));
    await execute({ kind: 'unpublish', id }, ctx);
    const after = await listEvents(firestore, id);

    expect(after).toHaveLength(before.length + 1);
    expect(after.slice(0, before.length).map((event) => event.id)).toEqual(ids);
    expect(after.at(-1)?.action).toBe('unpublish');
    expect((await readItem(firestore, id)).status).toBe('approved');

    const snapshot = await firestore.collection(REVIEW_EVENTS).get();
    expect(snapshot.size).toBeGreaterThanOrEqual(4);
  });
});
