import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { newsStatuses, type NewsStatus, type ReviewAction } from '@profause-web/shared';
import { describeEvent } from '../../src/events.js';
import { NEWS, applyAction, listEvents, readItem } from '../../src/repository.js';
import { nextStatus, TransitionError } from '../../src/transitions.js';
import { cleanup, clock, firestore, operator, reset, seedItem } from './harness.js';

/**
 * The transition table as rows: every action against every status, allowed or refused.
 * This is the emulator half of `transitions.test.ts`'s unit table — the same guard, but
 * exercised through the transaction that writes the item and appends the event, so a guard
 * that is right in isolation and bypassed in the write path fails here.
 */

const ACTIONS = [
  'approve',
  'reject',
  'publish',
  'unpublish',
  'edit',
] as const satisfies readonly ReviewAction[];

function idFor(action: string, status: NewsStatus): string {
  return `${action}-from-${status.replace(/_/g, '-')}`;
}

async function eventsFor(id: string) {
  return listEvents(firestore, id);
}

describe('the transition table, against the emulator', () => {
  beforeEach(reset);
  afterAll(cleanup);

  for (const status of newsStatuses) {
    for (const action of ACTIONS) {
      const allowed = (() => {
        try {
          return nextStatus(action, status);
        } catch (error) {
          if (error instanceof TransitionError) return undefined;
          throw error;
        }
      })();

      it(`${action} from ${status} is ${allowed === undefined ? 'refused' : `allowed → ${allowed ?? 'unchanged'}`}`, async () => {
        const id = idFor(action, status);
        await seedItem(id, {
          status,
          ...(status === 'published'
            ? { slug: `seeded-${id}`, publishedAt: '2026-12-01T00:00:00.000Z' }
            : {}),
        });
        const now = clock();
        const at = now();

        const input = {
          action,
          id,
          operator,
          at,
          ...(action === 'reject' ? { note: 'not relevant to this project' } : {}),
          ...(action === 'publish' ? { slug: `published-${id}` } : {}),
          ...(action === 'edit' ? { edits: { summary: 'An edited summary.' } } : {}),
        };

        if (allowed === undefined) {
          await expect(applyAction(firestore, input)).rejects.toThrow(
            new RegExp(`cannot ${action} an item in "${status}"`),
          );

          // A refusal that still wrote something is the defect this row exists to catch.
          const raw = await firestore.collection(NEWS).doc(id).get();
          expect(raw.data()?.status).toBe(status);
          expect(raw.data()?.updatedAt).toBeUndefined();
          expect(await eventsFor(id)).toEqual([]);
          return;
        }

        const result = await applyAction(firestore, input);
        const item = await readItem(firestore, id);
        const events = await eventsFor(id);

        expect(result.before.status).toBe(status);
        expect(item.status).toBe(allowed ?? status);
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
