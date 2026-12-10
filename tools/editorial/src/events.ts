import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import {
  reviewEventSchema,
  type ReviewAction,
  type ReviewEvent,
  type ReviewEventParsed,
} from '@profause-web/shared';
import type { Operator } from './operator.js';

/**
 * Building the append-only record of a review (invariant 4).
 *
 * Every state change goes through here, so `via`, the operator and the field diff exist on
 * every event by construction rather than by each command remembering them. Nothing in this
 * package updates or deletes an event: the writer only ever creates one.
 */
export type Change = { before: unknown; after: unknown };
export type Changes = Record<string, Change>;

/** The fields that differ between two item snapshots, in the order the caller lists them. */
export function diffFields(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  fields: readonly string[],
): Changes {
  const changes: Changes = {};
  for (const field of fields) {
    if (!isDeepStrictEqual(before[field], after[field])) {
      changes[field] = { before: before[field], after: after[field] };
    }
  }
  return changes;
}

export interface ReviewEventInput {
  newsItemId: string;
  action: ReviewAction;
  operator: Operator;
  /** ISO 8601 with an offset, as the contract's date schema requires. */
  at: string;
  note?: string | undefined;
  changes?: Changes | undefined;
  /** Injectable so a test can name the event it asserts on. */
  id?: string | undefined;
}

export function buildReviewEvent(input: ReviewEventInput): ReviewEventParsed {
  const event: ReviewEvent = {
    id: input.id ?? randomUUID(),
    newsItemId: input.newsItemId,
    action: input.action,
    // Self-asserted from EDITORIAL_OPERATOR (ADR-006): a label of who ran the command, not
    // an account id. No code may branch on either value.
    actorUid: input.operator.name,
    actorEmail: input.operator.email,
    via: 'editorial-cli',
    at: input.at,
    ...(input.note === undefined ? {} : { note: input.note }),
    ...(input.changes === undefined || Object.keys(input.changes).length === 0
      ? {}
      : { changes: input.changes }),
  };

  // Validated against the contract before the caller can write it, so a malformed event is
  // a refusal here rather than a document the public build has to tolerate later.
  return reviewEventSchema.parse(event);
}

/**
 * One line describing an event, for a failing assertion's message. "Three events in order"
 * is satisfied by an event that recorded the wrong `changes`, so a row that fails prints
 * the event it read: action, the transition it claims, `via`, operator and the changed keys.
 */
export function describeEvent(event: ReviewEventParsed, from: string, to: string): string {
  const changed =
    event.changes === undefined
      ? 'no field changes'
      : `changes: ${Object.keys(event.changes).join(', ')}`;
  const note = event.note === undefined ? '' : `, note ${JSON.stringify(event.note)}`;
  return `${event.action}: ${from} → ${to}, via ${event.via ?? '(unset)'}, operator ${event.actorUid} <${event.actorEmail}>${note}, ${changed}`;
}
