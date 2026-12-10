import { z } from 'zod';

/**
 * The operator recorded on every `ReviewEvent` — `EDITORIAL_OPERATOR` as `name <email>`
 * (docs/ARCHITECTURE.md §5 and the environment table in §6).
 *
 * ADR-006: nothing authenticates this value. It is what the owner's machine declares, so a
 * review history records what was declared and no behaviour may branch on it. The parse is
 * strict for that reason: a malformed value is refused before any document is written, so
 * an event is never unattributed and never half-attributed.
 */
const operatorSchema = z.object({
  name: z.string().trim().min(1),
  email: z.email(),
});

export type Operator = z.output<typeof operatorSchema>;

export function parseOperator(raw: string): Operator {
  const match = /^\s*(.*?)\s*<([^<>]+)>\s*$/.exec(raw);
  if (match === null) {
    throw new Error(
      `EDITORIAL_OPERATOR must read "name <email>"; got ${JSON.stringify(raw)}. Nothing else identifies the operator a ReviewEvent is attributed to.`,
    );
  }

  const [, name, email] = match;
  const parsed = operatorSchema.safeParse({ name, email });
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || '(root)'} (${issue.message})`)
      .join('; ');
    throw new Error(`EDITORIAL_OPERATOR is invalid: ${problems}. Expected "name <email>".`);
  }

  return parsed.data;
}
