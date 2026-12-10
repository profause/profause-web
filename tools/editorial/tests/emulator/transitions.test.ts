import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { newsStatuses, type NewsStatus, type ReviewAction } from '@profause-web/shared';
import { describeEvent } from '../../src/events.js';
import { NEWS, applyAction, listEvents, readItem } from '../../src/repository.js';
import { cleanup, clock, firestore, operator, reset, seedItem } from './harness.js';

/**
 * The transition table as rows: every action against every status, allowed or refused.
 *
 * The expectation is a **literal**, not a call to `nextStatus`. The first version of this
 * file derived each row's expectation from the function under test, and a mutation that
 * allowed `publish` from `pending_review` renamed the row to "allowed → published" and left
 * the suite green: an expectation computed from the code it checks cannot fail. The table
 * below is the product decision (docs/BACKLOG.md, P4R-03), and `nextStatus` is what must
 * agree with it.
 */

const ALLOWED: ReadonlyArray<[ReviewAction, NewsStatus, NewsStatus | 'unchanged']> = [
  ['approve', 'pending_review', 'approved'],
  ['reject', 'pending_review', 'rejected'],
  ['reject', 'approved', 'rejected'],
  ['publish', 'approved', 'published'],
  ['unpublish', 'published', 'approved'],
  ['edit', 'pending_review', 'unchanged'],
  ['edit', 'approved', 'unchanged'],
  ['edit', 'rejected', 'unchanged'],
  ['edit', 'published', 'unchanged'],
];

const ACTIONS = [
  'approve',
  'reject',
  'publish',
  'unpublish',
  'edit',
] as const satisfies readonly ReviewAction[];

function expectation(
  action: ReviewAction,
  status: NewsStatus,
): NewsStatus | 'unchanged' | 'refused' {
  const row = ALLOWED.find(([a, s]) => a === action && s === status);
  return row === undefined ? 'refused' : row[2];
}

function idFor(action: string, status: NewsStatus): string {
  return `${action}-from-${status.replace(/_/g, '-')}`;
}

describe('the transition table, against the emulator', () => {
  beforeEach(reset);
  afterAll(cleanup);

  it('has one allowed row per transition the product allows, and no more', () => {
    expect(ALLOWED).toHaveLength(9);
    expect(new Set(ALLOWED.map(([action, status]) => `${action}/${status}`)).size).toBe(
      ALLOWED.length,
    );
  });

  for (const status of newsStatuses) {
    for (const action of ACTIONS) {
      const expected = expectation(action, status);

      it(`${action} from ${status} is ${expected}`, async () => {
        const id = idFor(action, status);
        await seedItem(id, {
          status,
          ...(status === 'published'
            ? { slug: `seeded-${id}`, publishedAt: '2026-12-01T00:00:00.000Z' }
            : {}),
        });
        const at = clock()();

        const input = {
          action,
          id,
          operator,
          at,
          ...(action === 'reject' ? { note: 'not relevant to this project' } : {}),
          ...(action === 'publish' ? { slug: `published-${id}` } : {}),
          ...(action === 'edit' ? { edits: { summary: 'An edited summary.' } } : {}),
        };

        if (expected === 'refused') {
          await expect(applyAction(firestore, input)).rejects.toThrow(
            new RegExp(`cannot ${action} an item in "${status}"`),
          );

          // A refusal that still wrote something is the defect this row exists to catch.
          const raw = await firestore.collection(NEWS).doc(id).get();
          expect(raw.data()?.status).toBe(status);
          expect(raw.data()?.updatedAt).toBeUndefined();
          expect(await listEvents(firestore, id)).toEqual([]);
          return;
        }

        const result = await applyAction(firestore, input);
        const item = await readItem(firestore, id);
        const events = await listEvents(firestore, id);

        expect(result.before.status).toBe(status);
        expect(item.status).toBe(expected === 'unchanged' ? status : expected);
        expect(result.event.action).toBe(action);
        expect(events).toHaveLength(1);
        expect(events[0]?.via).toBe('editorial-cli');
        expect(events[0]?.actorEmail).toBe(operator.email);

        if (action === 'publish') {
          expect(item.slug).toBe(`published-${id}`);
          expect(item.publishedAt).toBe(at);
        }
        if (action === 'reject') {
          expect(events[0]?.note).toBe('not relevant to this project');
        }
        if (action === 'edit') {
          expect(item.summary).toBe('An edited summary.');
          expect(Object.keys(events[0]?.changes ?? {})).toContain('summary');
        }

        // Every row prints what it wrote, so a failing neighbour's event is readable.
        console.log(`  ${describeEvent(result.event, status, item.status)}`);
      });
    }
  }
});
