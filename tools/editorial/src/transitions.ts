import type { NewsStatus, ReviewAction } from '@profause-web/shared';

/**
 * The CLI is the only code path that writes `approved`, `rejected` or `published`
 * (ADR-006). That claim is only worth as much as the table below, so the table is one pure
 * object rather than a chain of `if`s inside the commands: every command asks it, nothing
 * else decides, and a test can enumerate the refusals.
 *
 *   pending_review → approved → published
 *   pending_review | approved → rejected
 *   published → approved          (unpublish; the slug is kept, so re-publishing the same
 *                                  item does not silently change its URL)
 *   edit changes fields on any status and never the status itself.
 */
export interface TransitionRule {
  readonly from: readonly NewsStatus[];
  /** The status the action produces; `null` for an action that changes no status. */
  readonly to: NewsStatus | null;
}

export const TRANSITIONS: Readonly<Record<ReviewAction, TransitionRule>> = {
  approve: { from: ['pending_review'], to: 'approved' },
  reject: { from: ['pending_review', 'approved'], to: 'rejected' },
  publish: { from: ['approved'], to: 'published' },
  unpublish: { from: ['published'], to: 'approved' },
  edit: { from: ['pending_review', 'approved', 'rejected', 'published'], to: null },
};

export class TransitionError extends Error {
  override name = 'TransitionError';
}

/** The status `action` produces from `from`, or a refusal naming both the action and the allowed statuses. */
export function nextStatus(action: ReviewAction, from: NewsStatus): NewsStatus {
  const rule = TRANSITIONS[action];
  if (!rule.from.includes(from)) {
    throw new TransitionError(
      `cannot ${action} an item in "${from}"; ${action} is allowed from ${rule.from.map((status) => `"${status}"`).join(' or ')}`,
    );
  }
  return rule.to ?? from;
}

export class SlugError extends Error {
  override name = 'SlugError';
}

/**
 * `publish` sets `slug` and `publishedAt`, and this function is the only place either is
 * set: invariant 3 (a published item has a slug) would be one branch away from being false
 * if a command could compose the update itself.
 *
 * `publishedAt` is overwritten with the publication time on purpose (§6b): the field is the
 * item's date on this site, and the feed's original date survives in the `changes` diff the
 * `publish` event records. Returning both here keeps that overwrite in one function with
 * the slug.
 */
export function publishFields(
  slug: string,
  at: string,
): { status: 'published'; slug: string; publishedAt: string } {
  const trimmed = slug.trim();
  if (trimmed === '') {
    throw new SlugError(
      'publish needs a slug: a published item without one has no URL (invariant 3)',
    );
  }
  return { status: 'published', slug: trimmed, publishedAt: at };
}
