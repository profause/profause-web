import type { NewsStatus, ReviewAction } from '@profause-web/shared';

/**
 * The parts of the dashboard that carry a decision, kept out of the DOM layer so they can
 * be tested without a browser (P4-06).
 *
 * The dashboard module is imported dynamically and only for a verified administrator, so
 * what it renders is not a security boundary — but which action it offers for which
 * status is a product rule, and rules that live inside `addEventListener` callbacks are
 * rules with no test.
 */

/** Only `http(s)` values become an `href`; anything else is rendered as text. */
export function hrefFor(rawUrl: string): string | null {
  return /^https?:\/\//i.test(rawUrl) ? rawUrl : null;
}

/** The date shown in the queue: the day part of an ISO 8601 string, unchanged if unparsable. */
export function isoDay(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toISOString().slice(0, 10);
}

/**
 * The editorial actions offered for an item in a given status.
 *
 * The ladder is pending_review → approved → published, with reject available while an
 * item is still undecided and unpublish to take it back to approved. Nothing here can
 * publish an item that has no slug: `recordReview` refuses that, and the rules do too.
 */
export function availableActions(status: NewsStatus): ReviewAction[] {
  switch (status) {
    case 'pending_review':
      return ['approve', 'reject', 'edit'];
    case 'rejected':
      return ['approve', 'edit'];
    case 'approved':
      return ['reject', 'publish', 'edit'];
    case 'published':
      return ['unpublish', 'edit'];
  }
}

/** The one-line count above the queue, including any documents the contract rejected. */
export function summaryLine(status: NewsStatus, count: number, invalidCount: number): string {
  const label = status.replace('_', ' ');
  const base = `${count} item${count === 1 ? '' : 's'} in ${label}.`;

  if (invalidCount === 0) {
    return base;
  }

  return `${base} ${invalidCount} document${invalidCount === 1 ? '' : 's'} hidden: not readable as a news item.`;
}

/** The status an action moves an item to, or null for actions that only edit fields. */
export function statusAfter(action: ReviewAction): NewsStatus | null {
  switch (action) {
    case 'approve':
    case 'unpublish':
      return 'approved';
    case 'reject':
      return 'rejected';
    case 'publish':
      return 'published';
    case 'edit':
      return null;
  }
}
