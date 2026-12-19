/**
 * categories.integration.test.ts — Category domain database integration tests
 *
 * Covers:
 * - Category CRUD operations
 * - Unique name constraint
 *
 * State is reset per test via the transaction-rollback isolation strategy
 * registered in setup.ts (issue #2059).
 */
import { describe, it, expect } from 'vitest';
import { db } from './setup.js';

describe('Category CRUD operations', () => {
  it('creates a category', async () => {
    const category = await db.category.create({
      data: {
        name: 'Electrician',
        description: 'Electrical services',
        icon: '⚡',
      },
    });

    expect(category).toBeDefined();
    expect(category.name).toBe('Electrician');
    expect(category.description).toBe('Electrical services');
    expect(category.icon).toBe('⚡');
  });

  it('enforces unique category name', async () => {
    await db.category.create({
      data: { name: 'Plumbing' },
    });

    await expect(
      db.category.create({
        data: { name: 'Plumbing' },
      }),
    ).rejects.toThrow();
  });

  it('retrieves all categories', async () => {
    await db.category.create({ data: { name: 'Carpentry' } });
    await db.category.create({ data: { name: 'Painting' } });

    const categories = await db.category.findMany({
      where: { name: { in: ['Carpentry', 'Painting'] } },
    });
    expect(categories.length).toBe(2);
  });

  it('deletes a category', async () => {
    const category = await db.category.create({
      data: { name: 'To Be Deleted' },
    });

    await db.category.delete({ where: { id: category.id } });

    const found = await db.category.findUnique({ where: { id: category.id } });
    expect(found).toBeNull();
  });

  it('retrieves a category by id', async () => {
    const created = await db.category.create({
      data: { name: 'Masonry', description: 'Stone and brick work' },
    });

    const found = await db.category.findUnique({ where: { id: created.id } });

    expect(found).not.toBeNull();
    expect(found!.name).toBe('Masonry');
    expect(found!.description).toBe('Stone and brick work');
  });
});
