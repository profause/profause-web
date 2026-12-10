/** Review contracts — docs/ARCHITECTURE.md §5. */

export type ReviewAction = 'approve' | 'reject' | 'edit' | 'publish' | 'unpublish';

/**
 * How a review event was written (ADR-006): the local editorial CLI, or a hand edit in
 * the Firebase Console. Absent on events written before 2026-12-10, when the dashboard
 * still existed — which is why it is optional rather than required.
 */
export type ReviewVia = 'editorial-cli' | 'console';

export interface ReviewEvent {
  id: string;
  newsItemId: string;
  action: ReviewAction;
  actorUid: string;
  actorEmail: string;
  via?: ReviewVia | undefined;
  /** ISO 8601. */
  at: string;
  note?: string | undefined;
  changes?: Record<string, { before: unknown; after: unknown }> | undefined;
}
