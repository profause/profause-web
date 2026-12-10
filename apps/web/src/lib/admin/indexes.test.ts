import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  dashboardQuerySpecs,
  publishedSnapshotQuery,
  requiredIndexFields,
  type DashboardQuerySpec,
  type IndexField,
  type NewsListQuerySpec,
} from './queries';

/**
 * P4-02: the committed indexes must cover every query the dashboard runs.
 *
 * The emulator is no help here — it serves any query without a composite index — so the
 * check is static: the same specification that the repository turns into a Firestore
 * query is turned into the index that query requires, and the committed file must
 * contain it. `missingIndexes` is exercised against a spec that has no index on purpose,
 * so a checker that always answers "covered" fails this file instead of passing it.
 */

const indexesSchema = z.object({
  indexes: z.array(
    z.object({
      collectionGroup: z.string().min(1),
      queryScope: z.enum(['COLLECTION', 'COLLECTION_GROUP']),
      fields: z
        .array(
          z.object({
            fieldPath: z.string().min(1),
            order: z.enum(['ASCENDING', 'DESCENDING']),
          }),
        )
        .min(1),
    }),
  ),
  fieldOverrides: z.array(z.unknown()),
});

type IndexesFile = z.infer<typeof indexesSchema>;

function readIndexesFile(): IndexesFile {
  const source = readFileSync(
    new URL('../../../../../firestore.indexes.json', import.meta.url),
    'utf8',
  );
  return indexesSchema.parse(JSON.parse(source));
}

function indexKey(collectionGroup: string, fields: readonly IndexField[]): string {
  return `${collectionGroup}:${fields.map((field) => `${field.fieldPath} ${field.order}`).join(', ')}`;
}

/** Indexes the committed file provides, keyed so order and direction both matter. */
function committedIndexes(file: IndexesFile): Set<string> {
  return new Set(
    file.indexes.map((index) =>
      indexKey(
        index.collectionGroup,
        index.fields.map((field) => ({ fieldPath: field.fieldPath, order: field.order })),
      ),
    ),
  );
}

/** Specs whose required index is absent from the committed file. */
function missingIndexes(
  specs: readonly DashboardQuerySpec[],
  file: IndexesFile,
): DashboardQuerySpec[] {
  const committed = committedIndexes(file);
  return specs.filter((spec) => !committed.has(indexKey(spec.kind, requiredIndexFields(spec))));
}

function describeSpec(spec: DashboardQuerySpec): string {
  if (spec.kind === 'news') {
    return `${spec.kind}: status=${spec.status} sourceId=${spec.sourceId ?? '*'} category=${spec.category ?? '*'}`;
  }
  return `${spec.kind}: newsItemId=${spec.newsItemId}`;
}

describe('firestore.indexes.json', () => {
  it('parses and matches the deployed file schema', () => {
    const file = readIndexesFile();

    expect(file.indexes.length).toBeGreaterThan(0);
    expect(file.fieldOverrides).toEqual([]);
  });

  it('covers every query the dashboard runs', () => {
    const file = readIndexesFile();

    expect(missingIndexes(dashboardQuerySpecs, file).map(describeSpec)).toEqual([]);
  });

  it('reports a spec whose index is missing, so the check above can fail', () => {
    // A legal query shape the dashboard does not run yet: filtering by source and
    // category but sorting by the feed's own date. No committed index covers it, and
    // the checker has to say so — otherwise "covered" would only mean "not parsed".
    const uncovered: NewsListQuerySpec = {
      kind: 'news',
      status: 'approved',
      sourceId: 'src-astro',
      category: 'security',
      orderBy: 'publishedAt',
      direction: 'desc',
      limit: 10,
    };

    expect(missingIndexes([...dashboardQuerySpecs, uncovered], readIndexesFile())).toEqual([
      uncovered,
    ]);
    // The same spec with the committed sort field is covered, so the failure above is
    // about the missing index and not about the spec being unrepresentable.
    expect(
      missingIndexes([{ ...uncovered, sourceId: undefined, orderBy: 'collectedAt' }], readIndexesFile()),
    ).toEqual([]);
  });

  it('covers the published-item query the static snapshot uses', () => {
    const file = readIndexesFile();
    const spec = publishedSnapshotQuery();

    expect(missingIndexes([spec], file)).toEqual([]);
    expect(requiredIndexFields(spec)).toEqual([
      { fieldPath: 'status', order: 'ASCENDING' },
      { fieldPath: 'publishedAt', order: 'DESCENDING' },
    ]);
  });

  it('rejects a malformed index file instead of treating it as empty', () => {
    const broken = { indexes: [{ collectionGroup: 'news', queryScope: 'COLLECTION', fields: [] }] };

    expect(indexesSchema.safeParse(broken).success).toBe(false);
  });
});

describe('requiredIndexFields', () => {
  it('puts the equality filters first, then the sort field', () => {
    expect(
      requiredIndexFields({
        kind: 'news',
        status: 'pending_review',
        sourceId: 'src-astro',
        category: 'frontend',
        orderBy: 'collectedAt',
        direction: 'desc',
        limit: 25,
      }),
    ).toEqual([
      { fieldPath: 'status', order: 'ASCENDING' },
      { fieldPath: 'sourceId', order: 'ASCENDING' },
      { fieldPath: 'category', order: 'ASCENDING' },
      { fieldPath: 'collectedAt', order: 'DESCENDING' },
    ]);
  });

  it('describes the review-history query as one equality field plus the sort', () => {
    expect(
      requiredIndexFields({
        kind: 'reviewEvents',
        newsItemId: 'news-0001',
        orderBy: 'at',
        direction: 'desc',
        limit: 100,
      }),
    ).toEqual([
      { fieldPath: 'newsItemId', order: 'ASCENDING' },
      { fieldPath: 'at', order: 'DESCENDING' },
    ]);
  });
});
