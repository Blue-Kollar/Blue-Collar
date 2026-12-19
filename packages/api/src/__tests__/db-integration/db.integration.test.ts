/**
 * db.integration.test.ts — Database connection integration tests
 *
 * This file covers only database connectivity checks. Domain-specific tests
 * have been split into separate files by domain (issue #2059):
 *
 *   - users.integration.test.ts    — User CRUD, constraints, timestamps, optional fields
 *   - categories.integration.test.ts — Category CRUD and constraints
 *   - workers.integration.test.ts  — Worker CRUD, relationships, FK constraints,
 *                                    query filters, pagination, transactions
 *
 * State is reset per test via the transaction-rollback isolation strategy
 * registered in setup.ts. No beforeAll/afterAll fixture setup is needed —
 * each test creates its own data inside the rolled-back transaction.
 */
import { describe, it, expect } from 'vitest';
import { db, TEST_DB_URL } from './setup.js';

// ── Database Connection ────────────────────────────────────────────────────────

describe('Database connection', () => {
  it('connects to the test database', async () => {
    expect(TEST_DB_URL).toBeDefined();
    const result = await db.$queryRaw`SELECT 1 as alive`;
    expect(result).toEqual([{ alive: 1 }]);
  });

  it('runs against the correct database (not production)', () => {
    expect(TEST_DB_URL).not.toContain('bluecollar_prod');
    expect(TEST_DB_URL).not.toContain('production');
  });
});
