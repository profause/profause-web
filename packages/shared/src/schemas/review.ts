import { z } from 'zod';
import type { ReviewAction, ReviewVia } from '../types/review.js';
import { isoDateTimeSchema } from './news.js';

export const reviewActions = [
  'approve',
  'reject',
  'edit',
  'publish',
  'unpublish',
] as const satisfies readonly ReviewAction[];

export const reviewActionSchema = z.enum(reviewActions);

/**
 * Where a review event came from (ADR-006). Optional: events written before
 * 2026-12-10 came from the dashboard that no longer exists.
 */
export const reviewVias = ['editorial-cli', 'console'] as const satisfies readonly ReviewVia[];

export const reviewViaSchema = z.enum(reviewVias);

export const reviewChangeSchema = z.object({
  before: z.unknown(),
  after: z.unknown(),
});

export const reviewChangesSchema = z.record(z.string(), reviewChangeSchema);

export const reviewEventSchema = z.object({
  id: z.string().min(1),
  newsItemId: z.string().min(1),
  action: reviewActionSchema,
  actorUid: z.string().min(1),
  actorEmail: z.email(),
  via: reviewViaSchema.optional(),
  at: isoDateTimeSchema,
  note: z.string().max(2000).optional(),
  changes: reviewChangesSchema.optional(),
});

export type ReviewEventParsed = z.output<typeof reviewEventSchema>;
