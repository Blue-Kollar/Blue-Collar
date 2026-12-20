/**
 * workers.integration.test.ts — Worker domain database integration tests
 *
 * Covers:
 * - Worker CRUD with foreign key relationships (user, category, location)
 * - Foreign key constraint enforcement
 * - Query filters and pagination
 * - Transaction commit and rollback
 *
 * State is reset per test via the transaction-rollback isolation strategy
 * registered in setup.ts (issue #2059). Each test creates its own prerequisite
 * records (category, location, user) within the rolled-back transaction, so
 * no shared mutable state leaks between tests.
 */
import { describe, it, expect } from 'vitest';
import { db } from './setup.js';

// ── Helpers ────────────────────────────────────────────────────────────────────

async function createTestCategory(name = 'Test Plumbing') {
  return db.category.create({
    data: { name, description: 'Test category' },
  });
}

async function createTestLocation() {
  return db.location.create({
    data: {
      city: 'Testville',
      state: 'TS',
      country: 'Testland',
      lat: 40.7128,
      lng: -74.006,
    },
  });
}

async function createCuratorUser(email: string) {
  return db.user.create({
    data: { email, firstName: 'Curator', lastName: 'User', role: 'curator' },
  });
}

// ── Worker CRUD with Relationships ─────────────────────────────────────────────

describe('Worker CRUD with relationships', () => {
  it('creates a worker linked to a user and category', async () => {
    const category = await createTestCategory();
    const location = await createTestLocation();
    const user = await createCuratorUser('worker-owner@example.com');

    const worker = await db.worker.create({
      data: {
        name: 'Test Worker',
        bio: 'A skilled worker',
        categoryId: category.id,
        curatorId: user.id,
        locationId: location.id,
        isActive: true,
      },
    });

    expect(worker).toBeDefined();
    expect(worker.name).toBe('Test Worker');
    expect(worker.categoryId).toBe(category.id);
    expect(worker.curatorId).toBe(user.id);
    expect(worker.locationId).toBe(location.id);
    expect(worker.isActive).toBe(true);
  });

  it('retrieves a worker with its category relation', async () => {
    const category = await createTestCategory('Electrical Work');
    const user = await createCuratorUser('relation-test@example.com');

    const worker = await db.worker.create({
      data: { name: 'Related Worker', categoryId: category.id, curatorId: user.id },
    });

    const found = await db.worker.findUnique({
      where: { id: worker.id },
      include: { category: true },
    });

    expect(found).not.toBeNull();
    expect(found!.category).toBeDefined();
    expect(found!.category.name).toBe('Electrical Work');
  });

  it('retrieves a worker with its curator (user) relation', async () => {
    const category = await createTestCategory('Painting');
    const user = await db.user.create({
      data: {
        email: 'curator-relation@example.com',
        firstName: 'Curator',
        lastName: 'Tester',
        role: 'curator',
      },
    });

    const worker = await db.worker.create({
      data: { name: 'Curator Worker', categoryId: category.id, curatorId: user.id },
    });

    const found = await db.worker.findUnique({
      where: { id: worker.id },
      include: { curator: true },
    });

    expect(found).not.toBeNull();
    expect(found!.curator).toBeDefined();
    expect(found!.curator.email).toBe('curator-relation@example.com');
  });

  it('defaults isActive to true', async () => {
    const category = await createTestCategory('Carpentry');
    const user = await createCuratorUser('active-default@example.com');

    const worker = await db.worker.create({
      data: { name: 'Active Worker', categoryId: category.id, curatorId: user.id },
    });

    expect(worker.isActive).toBe(true);
  });

  it('can toggle isActive', async () => {
    const category = await createTestCategory('Welding');
    const user = await createCuratorUser('toggle-active@example.com');

    const worker = await db.worker.create({
      data: { name: 'Toggle Worker', categoryId: category.id, curatorId: user.id, isActive: true },
    });

    const deactivated = await db.worker.update({
      where: { id: worker.id },
      data: { isActive: false },
    });

    expect(deactivated.isActive).toBe(false);
  });
});

// ── Foreign Key Constraints ────────────────────────────────────────────────────

describe('Worker foreign key constraints', () => {
  it('enforces foreign key constraint on categoryId', async () => {
    const user = await createCuratorUser('fk-test@example.com');

    await expect(
      db.worker.create({
        data: {
          name: 'FK Worker',
          categoryId: 'non-existent-category-id',
          curatorId: user.id,
        },
      }),
    ).rejects.toThrow();
  });

  it('enforces foreign key constraint on curatorId', async () => {
    const category = await createTestCategory('Roofing');

    await expect(
      db.worker.create({
        data: {
          name: 'Orphan Worker',
          categoryId: category.id,
          curatorId: 'non-existent-user-id',
        },
      }),
    ).rejects.toThrow();
  });
});

// ── Query Filters & Pagination ─────────────────────────────────────────────────

describe('Worker query filters and pagination', () => {
  it('filters workers by isActive', async () => {
    const category = await createTestCategory('Flooring');
    const user = await createCuratorUser('filter-test@example.com');

    await db.worker.create({
      data: { name: 'Active Worker', categoryId: category.id, curatorId: user.id, isActive: true },
    });
    await db.worker.create({
      data: {
        name: 'Inactive Worker',
        categoryId: category.id,
        curatorId: user.id,
        isActive: false,
      },
    });

    const activeWorkers = await db.worker.findMany({
      where: { isActive: true, curatorId: user.id },
    });

    expect(activeWorkers).toHaveLength(1);
    expect(activeWorkers.every((w) => w.isActive)).toBe(true);
  });

  it('filters workers by categoryId', async () => {
    const category1 = await createTestCategory('Plumbing Filter');
    const category2 = await createTestCategory('Electrical Filter');
    const user = await createCuratorUser('cat-filter@example.com');

    await db.worker.create({
      data: { name: 'Plumbing Worker', categoryId: category1.id, curatorId: user.id },
    });
    await db.worker.create({
      data: { name: 'Electric Worker', categoryId: category2.id, curatorId: user.id },
    });

    const plumbingWorkers = await db.worker.findMany({
      where: { categoryId: category1.id },
    });

    expect(plumbingWorkers.every((w) => w.categoryId === category1.id)).toBe(true);
  });

  it('supports pagination with take and skip', async () => {
    const category = await createTestCategory('Tiling');
    const user = await createCuratorUser('paginate@example.com');

    for (let i = 0; i < 5; i++) {
      await db.worker.create({
        data: { name: `Page Worker ${i}`, categoryId: category.id, curatorId: user.id },
      });
    }

    const page1 = await db.worker.findMany({
      where: { curatorId: user.id },
      orderBy: { createdAt: 'asc' },
      take: 2,
      skip: 0,
    });

    const page2 = await db.worker.findMany({
      where: { curatorId: user.id },
      orderBy: { createdAt: 'asc' },
      take: 2,
      skip: 2,
    });

    expect(page1).toHaveLength(2);
    expect(page2).toHaveLength(2);
    expect(page1[0]!.id).not.toBe(page2[0]!.id);
  });
});

// ── Transaction Behavior ───────────────────────────────────────────────────────

describe('Transaction behavior', () => {
  it('commits a transaction on success', async () => {
    const category = await createTestCategory('Drainage');
    const result = await db.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: { email: 'tx-commit@example.com', firstName: 'TX', lastName: 'Commit' },
      });

      const worker = await tx.worker.create({
        data: { name: 'TX Worker', categoryId: category.id, curatorId: user.id },
      });

      return { user, worker };
    });

    expect(result.user).toBeDefined();
    expect(result.worker).toBeDefined();

    const foundUser = await db.user.findUnique({ where: { id: result.user.id } });
    const foundWorker = await db.worker.findUnique({ where: { id: result.worker.id } });
    expect(foundUser).not.toBeNull();
    expect(foundWorker).not.toBeNull();
  });

  it('rolls back a transaction on failure', async () => {
    const before = await db.user.count();

    try {
      await db.$transaction(async (tx) => {
        await tx.user.create({
          data: { email: 'tx-rollback@example.com', firstName: 'TX', lastName: 'Rollback' },
        });
        throw new Error('Intentional rollback');
      });
    } catch {
      // Expected
    }

    const after = await db.user.count();
    expect(after).toBe(before);
  });
});
