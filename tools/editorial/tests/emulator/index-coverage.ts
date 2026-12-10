import type { QueryShape } from '../../src/repository.js';

/**
 * Index coverage, statically: the Firestore emulator serves a query with no index at all,
 * so it cannot be the oracle. A row is one query the CLI actually issues, its tuple is built
 * from the same `QueryShape` the query is constructed from (never retyped), and the oracle is
 * `firestore.indexes.json`.
 */

export interface DeclaredIndex {
  collectionGroup: string;
  queryScope: string;
  fields: Array<{ fieldPath: string; order?: string }>;
}

export interface IndexRow {
  name: string;
  shape: QueryShape;
}

/** Firestore needs a composite index once an equality filter is combined with an order. */
export function needsComposite(shape: QueryShape): boolean {
  return shape.where.length > 1 || (shape.where.length === 1 && shape.orderBy.length > 0);
}

/** The tuple a row prints, so a failure names the query rather than a line number. */
export function tuple(shape: QueryShape): string {
  const parts = [
    ...shape.where.map((condition) => `${condition.field} == <param>`),
    ...shape.orderBy.map((order) => `${order.field} ${order.direction}`),
  ];
  return `${shape.collection}: ${parts.join(', ') || '(no filters)'}`;
}

export function coveringIndex(
  shape: QueryShape,
  indexes: readonly DeclaredIndex[],
): DeclaredIndex | undefined {
  const whereFields = shape.where.map((condition) => condition.field).sort();
  const orderFields = shape.orderBy.map(
    (order) => `${order.field}:${order.direction === 'desc' ? 'DESCENDING' : 'ASCENDING'}`,
  );

  return indexes.find((index) => {
    if (index.collectionGroup !== shape.collection) return false;
    if (index.queryScope !== 'COLLECTION') return false;
    if (index.fields.length !== whereFields.length + orderFields.length) return false;

    const leading = index.fields
      .slice(0, whereFields.length)
      .map((field) => field.fieldPath)
      .sort();
    if (leading.join(',') !== whereFields.join(',')) return false;

    const trailing = index.fields
      .slice(whereFields.length)
      .map((field) => `${field.fieldPath}:${field.order ?? 'ASCENDING'}`);
    return trailing.join(',') === orderFields.join(',');
  });
}

export interface CoverageResult {
  /** Rows that needed a composite index and found one. */
  checked: number;
  /** Every row's verdict, printed by the caller. */
  lines: string[];
  /** Rows whose tuple has no declared index — the failure text. */
  missing: string[];
}

export function checkIndexCoverage(
  rows: readonly IndexRow[],
  indexes: readonly DeclaredIndex[],
  source: string,
): CoverageResult {
  const lines: string[] = [];
  const missing: string[] = [];
  let checked = 0;

  for (const row of rows) {
    const name = tuple(row.shape);
    if (!needsComposite(row.shape)) {
      lines.push(`${row.name}: ${name} — no composite needed, the automatic index serves it`);
      continue;
    }

    const index = coveringIndex(row.shape, indexes);
    if (index === undefined) {
      missing.push(`${row.name}: ${name}`);
      lines.push(`${row.name}: ${name} — NO DECLARED INDEX in ${source}`);
      continue;
    }

    checked += 1;
    const fields = index.fields
      .map((field) => `${field.fieldPath} ${field.order ?? 'ASCENDING'}`)
      .join(', ');
    lines.push(
      `${row.name}: ${name} — covered by ${index.collectionGroup}(${fields}) in ${source}`,
    );
  }

  return { checked, lines, missing };
}
