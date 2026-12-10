/** Review contracts — docs/ARCHITECTURE.md §5. */

export type ReviewAction = 'approve' | 'reject' | 'edit' | 'publish' | 'unpublish';

export interface ReviewEvent {
  id: string;
  newsItemId: string;
  action: ReviewAction;
  actorUid: string;
  actorEmail: string;
  /** ISO 8601. */
  at: string;
  note?: string | undefined;
  changes?: Record<string, { before: unknown; after: unknown }> | undefined;
}
