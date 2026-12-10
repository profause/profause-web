import { describe, expect, it } from 'vitest';
import { buildReviewEvent, describeEvent, diffFields } from '../src/events.js';
import type { Operator } from '../src/operator.js';

const OPERATOR: Operator = { name: 'Ada Lovelace', email: 'ada@example.com' };
const AT = '2026-12-10T21:00:00.000Z';

describe('buildReviewEvent', () => {
  it('stamps via, the operator and a fresh id', () => {
    const event = buildReviewEvent({
      newsItemId: 'item-1',
      action: 'approve',
      operator: OPERATOR,
      at: AT,
      changes: { status: { before: 'pending_review', after: 'approved' } },
    });

    expect(event.via).toBe('editorial-cli');
    expect(event.actorUid).toBe('Ada Lovelace');
    expect(event.actorEmail).toBe('ada@example.com');
    expect(event.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  });

  it('omits note and changes when they carry nothing, rather than writing empty ones', () => {
    const event = buildReviewEvent({
      newsItemId: 'item-1',
      action: 'edit',
      operator: OPERATOR,
      at: AT,
      changes: {},
    });
    expect('note' in event).toBe(false);
    expect('changes' in event).toBe(false);
  });

  it('keeps a note when there is one', () => {
    const event = buildReviewEvent({
      newsItemId: 'item-1',
      action: 'reject',
      operator: OPERATOR,
      at: AT,
      note: 'duplicate of item-0',
    });
    expect(event.note).toBe('duplicate of item-0');
  });

  it('refuses an event the contract rejects', () => {
    expect(() =>
      buildReviewEvent({ newsItemId: '', action: 'approve', operator: OPERATOR, at: AT }),
    ).toThrow();
    expect(() =>
      buildReviewEvent({
        newsItemId: 'item-1',
        action: 'approve',
        operator: OPERATOR,
        at: 'yesterday',
      }),
    ).toThrow();
  });
});

describe('diffFields', () => {
  it('reports only the fields that changed, with both sides', () => {
    const changes = diffFields(
      { status: 'approved', slug: undefined, summary: 'old', tags: ['a'] },
      { status: 'published', slug: 'my-slug', summary: 'old', tags: ['a'] },
      ['status', 'slug', 'summary', 'tags'],
    );

    expect(changes).toEqual({
      status: { before: 'approved', after: 'published' },
      slug: { before: undefined, after: 'my-slug' },
    });
  });

  it('compares arrays and objects by value, not by identity', () => {
    const changes = diffFields({ tags: ['a', 'b'] }, { tags: ['a', 'b'] }, ['tags']);
    expect(changes).toEqual({});
  });

  it('reports a cleared field as an explicit removal', () => {
    const changes = diffFields({ summary: 'a summary' }, {}, ['summary']);
    expect(changes).toEqual({ summary: { before: 'a summary', after: undefined } });
  });
});

describe('describeEvent', () => {
  it('names the transition, how it was written, who ran it and what changed', () => {
    const event = buildReviewEvent({
      newsItemId: 'item-1',
      action: 'publish',
      operator: OPERATOR,
      at: AT,
      changes: {
        status: { before: 'approved', after: 'published' },
        slug: { before: undefined, after: 'my-slug' },
      },
    });

    expect(describeEvent(event, 'approved', 'published')).toBe(
      'publish: approved → published, via editorial-cli, operator Ada Lovelace <ada@example.com>, changes: status, slug',
    );
  });

  it('says so when nothing changed, and carries the note', () => {
    const event = buildReviewEvent({
      newsItemId: 'item-1',
      action: 'edit',
      operator: OPERATOR,
      at: AT,
      note: 'no-op',
    });
    expect(describeEvent(event, 'approved', 'approved')).toBe(
      'edit: approved → approved, via editorial-cli, operator Ada Lovelace <ada@example.com>, note "no-op", no field changes',
    );
  });
});
