import { z } from 'zod';

export const adminClaimsSchema = z.object({
  admin: z.literal(true),
});

export type AdminClaimsParsed = z.output<typeof adminClaimsSchema>;
