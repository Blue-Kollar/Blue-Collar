/**
 * Verifies the query-index migration for issue #2029 stays in sync with
 * schema.prisma: every index it creates is declared in the schema, and the
 * indexes used by the list endpoints are present.
 *
 * Prisma names an index `<Model>_<col1>_<col2>_idx`.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';

const apiRoot = path.resolve(import.meta.dirname, '../..');
const schema = readFileSync(path.join(apiRoot, 'prisma/schema.prisma'), 'utf8');
const migration = readFileSync(
  path.join(apiRoot, 'prisma/migrations/20261217_issue_2029_query_indexes/migration.sql'),
  'utf8',
);

function schemaIndexNames(): Set<string> {
  const names = new Set<string>();
  const modelRe = /^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm;
  let model: RegExpExecArray | null;
  while ((model = modelRe.exec(schema))) {
    const [, modelName, body] = model;
    const indexRe = /@@index\(\[([^\]]+)\]/g;
    let idx: RegExpExecArray | null;
    while ((idx = indexRe.exec(body))) {
      const cols = idx[1].split(',').map((c) => c.trim());
      names.add(`${modelName}_${cols.join('_')}_idx`);
    }
  }
  return names;
}

function migrationIndexNames(): string[] {
  return [...migration.matchAll(/CREATE INDEX "([^"]+)"/g)].map((m) => m[1]);
}

describe('issue #2029 query-index migration', () => {
  const schemaNames = schemaIndexNames();
  const created = migrationIndexNames();

  it('creates at least one index', () => {
    expect(created.length).toBeGreaterThan(0);
  });

  it.each(created)('index %s is declared in schema.prisma', (name) => {
    expect(schemaNames.has(name)).toBe(true);
  });

  it('creates no duplicate indexes', () => {
    expect(new Set(created).size).toBe(created.length);
  });

  it('covers the worker-directory and review list queries', () => {
    expect(created).toContain('Worker_isActive_categoryId_deletedAt_createdAt_idx');
    expect(created).toContain('Review_workerId_status_createdAt_idx');
  });
});
