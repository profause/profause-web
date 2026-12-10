import { createHash } from 'node:crypto';
import { deleteApp, getApps } from 'firebase-admin/app';
import {
  newsItemSchema,
  type NewsItemInput,
  type NewsItemParsed,
  type NewsStatus,
} from '@profause-web/shared';
import { createServices, type EditorialServices } from '../../src/admin.js';
import type { Io } from '../../src/cli.js';
import { NEWS, REVIEW_EVENTS, SOURCES } from '../../src/repository.js';
import type { EditorialTarget } from '../../src/env.js';
import type { Operator } from '../../src/operator.js';
import { guard } from './guard.js';

/**
 * The suite's one Admin SDK app, and the fixtures around it. Importing this file is what
 * arms the guard for a test file (it runs `guard()` again, so a file run on its own refuses
 * the same way the suite does).
 */
export const env = guard();
export const services: EditorialServices = createServices(env.target);
export const target: EditorialTarget = env.target;
export const operator: Operator = env.operator;

const firestore = services.firestore;
const bucket = services.storage.bucket(services.bucketName);

export function fingerprint(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** Every document and object the suite could have written, gone. */
export async function reset(): Promise<void> {
  for (const name of [NEWS, REVIEW_EVENTS, SOURCES]) {
    const snapshot = await firestore.collection(name).limit(500).get();
    if (snapshot.empty) continue;
    const batch = firestore.batch();
    for (const doc of snapshot.docs) batch.delete(doc.ref);
    await batch.commit();
  }

  const [files] = await bucket.getFiles();
  await Promise.all(files.map((file) => file.delete().catch(() => undefined)));
}

/** Closes the one app, so a process is free of it after a file finishes. */
export async function cleanup(): Promise<void> {
  for (const app of getApps()) {
    await deleteApp(app);
  }
}

export interface SeedOverrides extends Partial<NewsItemInput> {
  status?: NewsStatus;
}

/** A contract-valid item, written with `create` so an existing id is a failure, not an overwrite. */
export async function seedItem(id: string, overrides: SeedOverrides = {}): Promise<NewsItemParsed> {
  const canonicalUrl = `https://example.test/${id}`;
  const item = newsItemSchema.parse({
    id,
    title: `Item ${id}`,
    description: 'A collected item used by the editorial CLI suite.',
    originalUrl: canonicalUrl,
    canonicalUrl,
    fingerprint: fingerprint(canonicalUrl),
    sourceId: 'feed-1',
    sourceName: 'Example Feed',
    category: 'backend',
    tags: ['fixture'],
    publishedAt: '2026-12-01T00:00:00.000Z',
    collectedAt: '2026-12-01T00:00:00.000Z',
    status: 'pending_review',
    ...overrides,
  } satisfies NewsItemInput);

  await firestore.collection(NEWS).doc(id).create(item);
  return item;
}

/** A clock that advances a minute per call, so "in order" is a fact rather than a tie. */
export function clock(start = '2026-12-10T10:00:00.000Z'): () => string {
  let next = Date.parse(start);
  return () => {
    const value = new Date(next).toISOString();
    next += 60_000;
    return value;
  };
}

/** A capturing sink plus the context `execute` needs, driven by a caller-supplied clock. */
export function context(now: () => string = clock()): {
  context: {
    services: EditorialServices;
    target: EditorialTarget;
    operator: Operator;
    now: () => string;
    write: (line: string) => void;
  };
  lines: string[];
} {
  const lines: string[] = [];
  return {
    lines,
    context: {
      services,
      target,
      operator,
      now,
      write: (line: string) => lines.push(line),
    },
  };
}

/** A sink whose every line is captured, for the `main`-level rows. */
export function sink(): Io & { outLines: string[]; errLines: string[] } {
  const outLines: string[] = [];
  const errLines: string[] = [];
  return {
    outLines,
    errLines,
    out: (line: string) => outLines.push(line),
    err: (line: string) => errLines.push(line),
  };
}

export { bucket, firestore };
