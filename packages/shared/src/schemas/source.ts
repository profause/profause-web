import { z } from 'zod';
import { httpUrlSchema, isoDateTimeSchema, newsCategorySchema } from './news.js';

export const newsSourceSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1),
  feedUrl: httpUrlSchema,
  enabled: z.boolean(),
  categories: z.array(newsCategorySchema),
  lastFetchedAt: isoDateTimeSchema.optional(),
  lastStatus: z.enum(['ok', 'error']).optional(),
  lastError: z.string().optional(),
});

export type NewsSourceParsed = z.output<typeof newsSourceSchema>;
