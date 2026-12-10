import { describe, expect, it } from 'vitest';
import {
  TRANSITIONS,
  SlugError,
  TransitionError,
  nextStatus,
  publishFields,
} from '../src/transitions.js';

describe('the transition table', () => {
  it('approves only from pending_review, naming the allowed status in the refusal', () => {
    expect(nextStatus('approve', 'pending_review')).toBe('approved');
    expect(() => nextStatus('approve', 'approved')).toThrow(TransitionError);
    expect(() => nextStatus('approve', 'approved')).toThrow(
      /cannot approve an item in "approved"; approve is allowed from "pending_review"/,
    );
  });

  it('refuses to publish anything that is not approved', () => {
    expect(nextStatus('publish', 'approved')).toBe('published');
    expect(() => nextStatus('publish', 'pending_review')).toThrow(
      /cannot publish an item in "pending_review"; publish is allowed from "approved"/,
    );
    expect(() => nextStatus('publish', 'published')).toThrow(TransitionError);
  });

  it('rejects from pending_review and from approved, but not from published', () => {
    expect(nextStatus('reject', 'pending_review')).toBe('rejected');
    expect(nextStatus('reject', 'approved')).toBe('rejected');
    expect(() => nextStatus('reject', 'published')).toThrow(
      /reject is allowed from "pending_review" or "approved"/,
    );
  });

  it('unpublishes to approved, and only from published', () => {
    expect(nextStatus('unpublish', 'published')).toBe('approved');
    expect(() => nextStatus('unpublish', 'approved')).toThrow(
      /unpublish is allowed from "published"/,
    );
  });

  it('lets edit change fields on every status but never the status', () => {
    for (const status of TRANSITIONS.edit.from) {
      expect(nextStatus('edit', status)).toBe(status);
    }
    expect(TRANSITIONS.edit.from).toHaveLength(4);
  });

  it('covers every action with at least one source status', () => {
    for (const [action, rule] of Object.entries(TRANSITIONS)) {
      expect(rule.from.length, action).toBeGreaterThan(0);
    }
  });
});

describe('publishFields', () => {
  it('sets the slug and the publication time together', () => {
    expect(publishFields('  my-slug ', '2026-12-10T21:00:00.000Z')).toEqual({
      status: 'published',
      slug: 'my-slug',
      publishedAt: '2026-12-10T21:00:00.000Z',
    });
  });

  it('refuses an empty slug, naming the invariant it protects', () => {
    expect(() => publishFields('   ', '2026-12-10T21:00:00.000Z')).toThrow(SlugError);
    expect(() => publishFields('   ', '2026-12-10T21:00:00.000Z')).toThrow(
      /publish needs a slug: a published item without one has no URL \(invariant 3\)/,
    );
  });
});
