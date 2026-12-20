/**
 * users.integration.test.ts — User domain database integration tests
 *
 * Covers:
 * - User CRUD operations
 * - User constraints (unique email, required fields)
 * - Optional fields
 * - Timestamps
 *
 * State is reset per test via the transaction-rollback isolation strategy
 * registered in setup.ts (issue #2059).
 */
import { describe, it, expect } from 'vitest';
import { db } from './setup.js';

// ── User CRUD ──────────────────────────────────────────────────────────────────

describe('User CRUD operations', () => {
  it('creates a user with all required fields', async () => {
    const user = await db.user.create({
      data: {
        email: 'crud-test@example.com',
        firstName: 'Crud',
        lastName: 'Tester',
        role: 'user',
      },
    });

    expect(user).toBeDefined();
    expect(user.id).toBeDefined();
    expect(user.email).toBe('crud-test@example.com');
    expect(user.firstName).toBe('Crud');
    expect(user.lastName).toBe('Tester');
    expect(user.role).toBe('user');
    expect(user.verified).toBe(false);
    expect(user.createdAt).toBeInstanceOf(Date);
    expect(user.updatedAt).toBeInstanceOf(Date);
  });

  it('retrieves a user by id', async () => {
    const created = await db.user.create({
      data: {
        email: 'retrieve-test@example.com',
        firstName: 'Retrieve',
        lastName: 'Tester',
        role: 'user',
      },
    });

    const found = await db.user.findUnique({ where: { id: created.id } });

    expect(found).not.toBeNull();
    expect(found!.email).toBe('retrieve-test@example.com');
    expect(found!.firstName).toBe('Retrieve');
  });

  it('retrieves a user by email (unique field)', async () => {
    await db.user.create({
      data: {
        email: 'unique-lookup@example.com',
        firstName: 'Lookup',
        lastName: 'Tester',
        role: 'curator',
      },
    });

    const found = await db.user.findUnique({
      where: { email: 'unique-lookup@example.com' },
    });

    expect(found).not.toBeNull();
    expect(found!.role).toBe('curator');
  });

  it('updates a user record', async () => {
    const user = await db.user.create({
      data: {
        email: 'update-test@example.com',
        firstName: 'Old',
        lastName: 'Name',
        role: 'user',
      },
    });

    const updated = await db.user.update({
      where: { id: user.id },
      data: { firstName: 'New', lastName: 'Updated' },
    });

    expect(updated.firstName).toBe('New');
    expect(updated.lastName).toBe('Updated');
    expect(updated.email).toBe('update-test@example.com');
  });

  it('soft-deletes a user (sets deletedAt)', async () => {
    const user = await db.user.create({
      data: {
        email: 'soft-delete-test@example.com',
        firstName: 'Delete',
        lastName: 'Me',
        role: 'user',
      },
    });

    expect(user.deletedAt).toBeNull();

    const softDeleted = await db.user.update({
      where: { id: user.id },
      data: { deletedAt: new Date() },
    });

    expect(softDeleted.deletedAt).not.toBeNull();
  });

  it('hard-deletes a user', async () => {
    const user = await db.user.create({
      data: {
        email: 'hard-delete-test@example.com',
        firstName: 'Hard',
        lastName: 'Delete',
        role: 'user',
      },
    });

    await db.user.delete({ where: { id: user.id } });

    const found = await db.user.findUnique({ where: { id: user.id } });
    expect(found).toBeNull();
  });
});

// ── User Constraints ───────────────────────────────────────────────────────────

describe('User constraints', () => {
  it('enforces unique email constraint', async () => {
    await db.user.create({
      data: {
        email: 'duplicate@example.com',
        firstName: 'First',
        lastName: 'User',
        role: 'user',
      },
    });

    await expect(
      db.user.create({
        data: {
          email: 'duplicate@example.com',
          firstName: 'Second',
          lastName: 'User',
          role: 'user',
        },
      }),
    ).rejects.toThrow();
  });

  it('enforces required email field', async () => {
    await expect(
      db.user.create({
        data: {
          email: '',
          firstName: 'No',
          lastName: 'Email',
          role: 'user',
        },
      }),
    ).rejects.toThrow();
  });

  it('enforces required firstName field', async () => {
    await expect(
      db.user.create({
        data: {
          email: 'no-firstname@example.com',
          firstName: '',
          lastName: 'Tester',
          role: 'user',
        },
      }),
    ).rejects.toThrow();
  });

  it('defaults role to "user" when not specified', async () => {
    const user = await db.user.create({
      data: {
        email: 'default-role@example.com',
        firstName: 'Default',
        lastName: 'Role',
      },
    });

    expect(user.role).toBe('user');
  });

  it('defaults verified to false', async () => {
    const user = await db.user.create({
      data: {
        email: 'unverified@example.com',
        firstName: 'Unverified',
        lastName: 'User',
      },
    });

    expect(user.verified).toBe(false);
  });
});

// ── Timestamps ─────────────────────────────────────────────────────────────────

describe('User timestamp behavior', () => {
  it('auto-generates createdAt and updatedAt on create', async () => {
    const before = new Date();
    const user = await db.user.create({
      data: {
        email: 'timestamps@example.com',
        firstName: 'Timestamp',
        lastName: 'Test',
      },
    });
    const after = new Date();

    expect(user.createdAt).toBeInstanceOf(Date);
    expect(user.updatedAt).toBeInstanceOf(Date);
    expect(user.createdAt.getTime()).toBeGreaterThanOrEqual(before.getTime());
    expect(user.createdAt.getTime()).toBeLessThanOrEqual(after.getTime());
  });

  it('auto-updates updatedAt on update', async () => {
    const user = await db.user.create({
      data: {
        email: 'updated-at@example.com',
        firstName: 'Update',
        lastName: 'Test',
      },
    });

    const originalUpdatedAt = user.updatedAt;

    const updated = await db.user.update({
      where: { id: user.id },
      data: { firstName: 'Updated' },
    });

    expect(updated.updatedAt.getTime()).toBeGreaterThanOrEqual(originalUpdatedAt.getTime());
  });
});

// ── Optional Fields ────────────────────────────────────────────────────────────

describe('User optional fields', () => {
  it('allows null for optional fields', async () => {
    const user = await db.user.create({
      data: {
        email: 'optional-nulls@example.com',
        firstName: 'Optional',
        lastName: 'Nulls',
        phone: null,
        avatar: null,
        bio: null,
        walletAddress: null,
        locationId: null,
      },
    });

    expect(user.phone).toBeNull();
    expect(user.avatar).toBeNull();
    expect(user.bio).toBeNull();
    expect(user.walletAddress).toBeNull();
    expect(user.locationId).toBeNull();
  });

  it('allows setting optional fields', async () => {
    const user = await db.user.create({
      data: {
        email: 'optional-set@example.com',
        firstName: 'Optional',
        lastName: 'Set',
        phone: '+1234567890',
        avatar: 'https://example.com/avatar.jpg',
        bio: 'Test bio',
      },
    });

    expect(user.phone).toBe('+1234567890');
    expect(user.avatar).toBe('https://example.com/avatar.jpg');
    expect(user.bio).toBe('Test bio');
  });
});

// ── Query Filters ──────────────────────────────────────────────────────────────

describe('User query filters', () => {
  it('orders users by createdAt', async () => {
    const user1 = await db.user.create({
      data: {
        email: 'order-1@example.com',
        firstName: 'First',
        lastName: 'User',
      },
    });

    const user2 = await db.user.create({
      data: {
        email: 'order-2@example.com',
        firstName: 'Second',
        lastName: 'User',
      },
    });

    const users = await db.user.findMany({
      orderBy: { createdAt: 'asc' },
      where: {
        email: { in: ['order-1@example.com', 'order-2@example.com'] },
      },
    });

    expect(users).toHaveLength(2);
    expect(users[0]!.id).toBe(user1.id);
    expect(users[1]!.id).toBe(user2.id);
  });
});
