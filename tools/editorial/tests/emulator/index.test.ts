import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { newsStatuses } from '@profause-web/shared';
import { EVENTS_QUERY, LIST_QUERY, SOURCES_QUERY, listQuery } from '../../src/repository.js';
import { checkIndexCoverage, tuple, type DeclaredIndex, type IndexRow } from './index-coverage.js';
import { cleanup, firestore, reset, seedItem } from './harness.js';

/**
 * Two halves of one table. The static half compares the tuples the CLI's queries are built
 * from against `firestore.indexes.json`; the emulator half runs those queries and prints how
 * many rows each read, so a query that matches nothing is visible rather than assumed.
 *
 * `EDITORIAL_INDEXES_FILE` exists for the control: point it at a copy with the declared index
 * removed and this row must red, naming the query. Without it the only way to run that
 * control is to edit the committed artefact.
 */

const DEFAULT_INDEXES = fileURLToPath(
  new URL('../../../../firestore.indexes.json', import.meta.url),
);

const ROWS: readonly IndexRow[] = [
  { name: 'list --status', shape: LIST_QUERY },
  { name: 'show <id> (review events)', shape: EVENTS_QUERY },
  { name: 'sources list', shape: SOURCES_QUERY },
];

describe('index coverage, against the queries the CLI issues', () => {
  afterAll(cleanup);

  it('has a non-empty table, because a coverage check over nothing passes whatever it says', () => {
    expect(ROWS.length).toBeGreaterThan(0);
  });

  it('finds a declared index for every composite query, and names the file it read', async () => {
    const file = process.env.EDITORIAL_INDEXES_FILE ?? DEFAULT_INDEXES;
    const parsed = JSON.parse(await readFile(file, 'utf8')) as { indexes?: DeclaredIndex[] };
    const indexes = parsed.indexes ?? [];

    const result = checkIndexCoverage(ROWS, indexes, file);
    console.log(`  indexes read from ${file}: ${indexes.length} declared index(es)`);
    for (const line of result.lines) console.log(`  ${line}`);

    expect(result.missing, `queries with no declared index:\n${result.missing.join('\n')}`).toEqual(
      [],
    );
    expect(result.checked).toBeGreaterThan(0);
  });

  it('reads rows with each list --status query, and says how many', async () => {
    await reset();
    await seedItem('index-pending', {
      status: 'pending_review',
      publishedAt: '2026-12-02T00:00:00.000Z',
    });
    await seedItem('index-approved', {
      status: 'approved',
      publishedAt: '2026-12-03T00:00:00.000Z',
    });
    await seedItem('index-rejected', {
      status: 'rejected',
      publishedAt: '2026-12-04T00:00:00.000Z',
    });
    await seedItem('index-published', {
      status: 'published',
      slug: 'index-published',
      publishedAt: '2026-12-05T00:00:00.000Z',
    });

    let total = 0;
    for (const status of newsStatuses) {
      const snapshot = await listQuery(firestore, status).get();
      console.log(`  list --status ${status}: ${tuple(LIST_QUERY)} — ${snapshot.size} row(s) read`);
      for (const doc of snapshot.docs) {
        expect(doc.data().status, `${doc.id} came back for status ${status}`).toBe(status);
      }
      total += snapshot.size;
    }

    // The non-empty guard on the row counts: four seeded items must be four rows, in total.
    expect(total).toBe(4);
    expect(total).toBeGreaterThan(0);
  });
});
