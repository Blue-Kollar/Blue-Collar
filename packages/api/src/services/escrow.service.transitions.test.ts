/**
 * escrow.service.transitions.test.ts — transitions and RPC failure coverage (#2064)
 *
 * Covers the state-machine transitions not exercised by existing tests plus
 * the RPC-failure path in resolveDispute. Uses shared mocks via the standard
 * makeRepo factory that includes `findSystemConfig` and `transaction`.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AppError } from '../utils/app-error.js';
import { createEscrowService } from './escrow.service.js';

// ── Module mocks ──────────────────────────────────────────────────────────────

vi.mock('../db.js', () => ({
  db: {
    systemConfig: {
      findUnique: vi.fn().mockResolvedValue(null),
    },
    escrowRecord: {
      findUnique: vi.fn().mockResolvedValue(null),
      update: vi.fn().mockResolvedValue(null),
    },
  },
}));

vi.mock('./notification.service.js', () => ({
  dispatchNotification: vi.fn().mockResolvedValue(undefined),
}));

import { db } from '../db.js';
import { dispatchNotification } from './notification.service.js';

// ── Constants ─────────────────────────────────────────────────────────────────

const PAYER_ID = 'user-payer';
const PAYEE_ID = 'user-payee';
const OUTSIDER_ID = 'user-stranger';
const ADMIN_ID = 'admin-001';
const ESCROW_ID = 'escrow-1';
const PAST = new Date(Date.now() - 60_000);
const FUTURE = new Date(Date.now() + 60 * 60 * 1000);

// ── Helpers ───────────────────────────────────────────────────────────────────

function escrow(overrides: Record<string, unknown> = {}) {
  return {
    id: ESCROW_ID,
    payerId: PAYER_ID,
    payeeId: PAYEE_ID,
    amountXlm: 50,
    status: 'active',
    expiresAt: PAST,
    ...overrides,
  };
}

/**
 * Build a minimal repository mock for `createEscrowService`.
 * Includes `findSystemConfig` (for the pause guard) and `transaction`
 * (for `withTransaction` calls inside fileEscrowDispute / resolveEscrowDispute).
 */
function makeRepo(overrides: Record<string, unknown> = {}) {
  const base: Record<string, unknown> = {
    findSystemConfig: vi.fn().mockResolvedValue(null),
    createEscrow: vi.fn().mockResolvedValue(escrow({ status: 'pending' })),
    findEscrow: vi.fn().mockResolvedValue(escrow()),
    findEscrowWithDisputes: vi.fn().mockResolvedValue(escrow({ disputes: [] })),
    updateEscrow: vi
      .fn()
      .mockImplementation(async (id: string, data: object) => ({ ...escrow(), ...data })),
    listEscrows: vi.fn().mockResolvedValue({ data: [], total: 0 }),
    createDisputeAndMarkEscrow: vi.fn().mockResolvedValue({ id: 'dsp-1' }),
    findDispute: vi.fn().mockResolvedValue({
      id: 'dsp-1',
      escrowId: ESCROW_ID,
      escrow: escrow(),
    }),
    updateDispute: vi
      .fn()
      .mockImplementation(async (id: string, data: object) => ({ id, ...data })),
    createAuditLog: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };

  // `withTransaction` in the service calls `repo.transaction(fn)` and passes
  // `fn` a reference to the repo itself as the transaction client, so all
  // writes within the transaction still go through the same mock objects.
  base.transaction = vi
    .fn()
    .mockImplementation((fn: (tx: unknown) => Promise<unknown>) => fn(base));

  return base;
}

beforeEach(() => {
  vi.mocked(db.systemConfig.findUnique).mockResolvedValue(null);
  vi.mocked(dispatchNotification).mockResolvedValue(undefined);
});

// ─────────────────────────────────────────────────────────────────────────────
// createEscrow — pause guard
// ─────────────────────────────────────────────────────────────────────────────

describe('EscrowService.createEscrow — pause guard', () => {
  it('throws 409 when escrowRepository reports the system is paused', async () => {
    const repo = makeRepo({
      findSystemConfig: vi.fn().mockResolvedValue({ key: 'isPaused', value: 'true' }),
    });
    const svc = createEscrowService({ escrowRepository: repo as any });

    await expect(
      svc.createEscrow({ payerId: PAYER_ID, payeeId: PAYEE_ID, amountXlm: 10, expiresAt: FUTURE }),
    ).rejects.toMatchObject({ statusCode: 409 });

    expect(repo.createEscrow).not.toHaveBeenCalled();
  });

  it('proceeds normally when findSystemConfig returns null', async () => {
    const repo = makeRepo();
    const svc = createEscrowService({ escrowRepository: repo as any });

    await svc.createEscrow({
      payerId: PAYER_ID,
      payeeId: PAYEE_ID,
      amountXlm: 10,
      expiresAt: FUTURE,
    });

    expect(repo.createEscrow).toHaveBeenCalledOnce();
  });

  it('proceeds normally when isPaused is false', async () => {
    const repo = makeRepo({
      findSystemConfig: vi.fn().mockResolvedValue({ key: 'isPaused', value: 'false' }),
    });
    const svc = createEscrowService({ escrowRepository: repo as any });

    await svc.createEscrow({
      payerId: PAYER_ID,
      payeeId: PAYEE_ID,
      amountXlm: 10,
      expiresAt: FUTURE,
    });

    expect(repo.createEscrow).toHaveBeenCalledOnce();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// activateEscrow → releaseEscrow transition
// ─────────────────────────────────────────────────────────────────────────────

describe('EscrowService — activate → release transition', () => {
  it('transitions pending → active → released in sequence', async () => {
    const pendingRecord = escrow({ status: 'pending' });
    const activeRecord = escrow({ status: 'active' });

    const repo = makeRepo({
      findEscrow: vi
        .fn()
        .mockResolvedValueOnce(pendingRecord) // activate fetch
        .mockResolvedValueOnce(activeRecord), // release fetch
      updateEscrow: vi
        .fn()
        .mockResolvedValueOnce({ ...activeRecord })
        .mockResolvedValueOnce({ ...activeRecord, status: 'released', releasedAt: new Date() }),
    });
    const svc = createEscrowService({ escrowRepository: repo as any });

    const activated = await svc.activateEscrow(ESCROW_ID, 'tx-1', PAYER_ID, 'user');
    expect(activated.status).toBe('active');

    const released = await svc.releaseEscrow(ESCROW_ID, PAYER_ID, 'user');
    expect(released.status).toBe('released');
    expect(released.releasedAt).toBeInstanceOf(Date);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// cancelEscrow — transition from pending
// ─────────────────────────────────────────────────────────────────────────────

describe('EscrowService.cancelEscrow — pending status', () => {
  it('cancels a pending escrow whose lock period has expired', async () => {
    const repo = makeRepo({
      findEscrow: vi.fn().mockResolvedValue(escrow({ status: 'pending', expiresAt: PAST })),
      updateEscrow: vi.fn().mockImplementation(async (_id: string, data: object) => ({
        ...escrow({ status: 'pending', expiresAt: PAST }),
        ...data,
      })),
    });
    const svc = createEscrowService({ escrowRepository: repo as any });

    const result = await svc.cancelEscrow(ESCROW_ID, PAYER_ID, 'user');

    expect(result.status).toBe('cancelled');
    expect(result.cancelledAt).toBeInstanceOf(Date);
  });

  it('throws 400 when cancelling a pending escrow still within the lock period as non-admin', async () => {
    const repo = makeRepo({
      findEscrow: vi.fn().mockResolvedValue(escrow({ status: 'pending', expiresAt: FUTURE })),
    });
    const svc = createEscrowService({ escrowRepository: repo as any });

    await expect(svc.cancelEscrow(ESCROW_ID, PAYER_ID, 'user')).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it('allows admin to cancel a pending escrow inside the lock period', async () => {
    const repo = makeRepo({
      findEscrow: vi.fn().mockResolvedValue(escrow({ status: 'pending', expiresAt: FUTURE })),
      updateEscrow: vi.fn().mockImplementation(async (_id: string, data: object) => ({
        ...escrow({ status: 'pending', expiresAt: FUTURE }),
        ...data,
      })),
    });
    const svc = createEscrowService({ escrowRepository: repo as any });

    const result = await svc.cancelEscrow(ESCROW_ID, ADMIN_ID, 'admin');
    expect(result.status).toBe('cancelled');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// cancelEscrow — invalid terminal states
// ─────────────────────────────────────────────────────────────────────────────

describe('EscrowService.cancelEscrow — terminal state guards', () => {
  it.each(['released', 'cancelled', 'disputed'])(
    'throws 400 when escrow is already %s',
    async (status) => {
      const repo = makeRepo({ findEscrow: vi.fn().mockResolvedValue(escrow({ status })) });
      const svc = createEscrowService({ escrowRepository: repo as any });

      await expect(svc.cancelEscrow(ESCROW_ID, PAYER_ID, 'user')).rejects.toMatchObject({
        statusCode: 400,
      });
      expect(repo.updateEscrow).not.toHaveBeenCalled();
    },
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// releaseEscrow — forbidden checks
// ─────────────────────────────────────────────────────────────────────────────

describe('EscrowService.releaseEscrow — access control', () => {
  it('payee cannot release (only payer or admin can)', async () => {
    const repo = makeRepo();
    const svc = createEscrowService({ escrowRepository: repo as any });

    await expect(svc.releaseEscrow(ESCROW_ID, PAYEE_ID, 'user')).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  it('outsider receives 403', async () => {
    const repo = makeRepo();
    const svc = createEscrowService({ escrowRepository: repo as any });

    await expect(svc.releaseEscrow(ESCROW_ID, OUTSIDER_ID, 'user')).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  it('admin can release any active escrow', async () => {
    const repo = makeRepo();
    const svc = createEscrowService({ escrowRepository: repo as any });

    await expect(svc.releaseEscrow(ESCROW_ID, ADMIN_ID, 'admin')).resolves.toBeDefined();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// fileEscrowDispute — with correct transaction mock
// ─────────────────────────────────────────────────────────────────────────────

describe('EscrowService.fileEscrowDispute — transaction-backed', () => {
  it('creates the dispute atomically via transaction and notifies the counterparty', async () => {
    const repo = makeRepo();
    const svc = createEscrowService({ escrowRepository: repo as any });

    const result = await svc.fileEscrowDispute(
      ESCROW_ID,
      PAYER_ID,
      'Work not done',
      'ipfs://proof',
    );

    expect(repo.transaction).toHaveBeenCalledOnce();
    expect(repo.createDisputeAndMarkEscrow).toHaveBeenCalledWith(
      ESCROW_ID,
      expect.objectContaining({
        escrowId: ESCROW_ID,
        filedById: PAYER_ID,
        reason: 'Work not done',
        evidence: 'ipfs://proof',
      }),
    );
    expect(result).toEqual({ id: 'dsp-1' });
    expect(dispatchNotification).toHaveBeenCalledWith(
      expect.objectContaining({ userId: PAYEE_ID }),
    );
  });

  it('payee can also file a dispute, notifying the payer', async () => {
    const repo = makeRepo();
    const svc = createEscrowService({ escrowRepository: repo as any });

    await svc.fileEscrowDispute(ESCROW_ID, PAYEE_ID, 'Was not paid');

    expect(dispatchNotification).toHaveBeenCalledWith(
      expect.objectContaining({ userId: PAYER_ID }),
    );
  });

  it('bubbles up an RPC failure from createDisputeAndMarkEscrow', async () => {
    const rpcError = new Error('DB connection lost');
    const repo = makeRepo({ createDisputeAndMarkEscrow: vi.fn().mockRejectedValue(rpcError) });
    const svc = createEscrowService({ escrowRepository: repo as any });

    await expect(svc.fileEscrowDispute(ESCROW_ID, PAYER_ID, 'reason')).rejects.toThrow(
      'DB connection lost',
    );
    expect(dispatchNotification).not.toHaveBeenCalled();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// resolveEscrowDispute — with correct transaction mock
// ─────────────────────────────────────────────────────────────────────────────

describe('EscrowService.resolveEscrowDispute — transaction-backed', () => {
  it('resolved dispute releases the escrow and writes an audit log', async () => {
    const repo = makeRepo();
    const svc = createEscrowService({ escrowRepository: repo as any });

    await svc.resolveEscrowDispute('dsp-1', ADMIN_ID, 'resolved', 'Work verified');

    expect(repo.transaction).toHaveBeenCalledOnce();
    expect(repo.updateEscrow).toHaveBeenCalledWith(
      ESCROW_ID,
      expect.objectContaining({ status: 'released', releasedAt: expect.any(Date) }),
    );
    expect(repo.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: ADMIN_ID,
        action: 'escrow.dispute.resolved',
        resourceId: 'dsp-1',
      }),
    );
    expect(dispatchNotification).toHaveBeenCalledTimes(2);
  });

  it('dismissed dispute cancels the escrow', async () => {
    const repo = makeRepo();
    const svc = createEscrowService({ escrowRepository: repo as any });

    await svc.resolveEscrowDispute('dsp-1', ADMIN_ID, 'dismissed');

    expect(repo.updateEscrow).toHaveBeenCalledWith(
      ESCROW_ID,
      expect.objectContaining({ status: 'cancelled', cancelledAt: expect.any(Date) }),
    );
  });

  it('under_review leaves escrow unchanged and does not notify', async () => {
    const repo = makeRepo();
    const svc = createEscrowService({ escrowRepository: repo as any });

    await svc.resolveEscrowDispute('dsp-1', ADMIN_ID, 'under_review');

    expect(repo.updateEscrow).not.toHaveBeenCalled();
    expect(dispatchNotification).not.toHaveBeenCalled();
  });

  it('bubbles up an RPC failure from updateDispute', async () => {
    const rpcError = new Error('RPC timeout');
    const repo = makeRepo({ updateDispute: vi.fn().mockRejectedValue(rpcError) });
    const svc = createEscrowService({ escrowRepository: repo as any });

    await expect(svc.resolveEscrowDispute('dsp-1', ADMIN_ID, 'resolved')).rejects.toThrow(
      'RPC timeout',
    );
  });

  it('bubbles up an RPC failure from createAuditLog', async () => {
    const rpcError = new Error('Audit log RPC failure');
    const repo = makeRepo({ createAuditLog: vi.fn().mockRejectedValue(rpcError) });
    const svc = createEscrowService({ escrowRepository: repo as any });

    await expect(svc.resolveEscrowDispute('dsp-1', ADMIN_ID, 'resolved')).rejects.toThrow(
      'Audit log RPC failure',
    );
  });

  it('throws 404 when the dispute does not exist', async () => {
    const repo = makeRepo({ findDispute: vi.fn().mockResolvedValue(null) });
    const svc = createEscrowService({ escrowRepository: repo as any });

    await expect(svc.resolveEscrowDispute('missing', ADMIN_ID, 'resolved')).rejects.toMatchObject({
      statusCode: 404,
    });
    expect(repo.transaction).not.toHaveBeenCalled();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// getEscrow — notification side-effects on happy paths
// ─────────────────────────────────────────────────────────────────────────────

describe('EscrowService — notification side effects', () => {
  it('notifies both parties on createEscrow', async () => {
    const repo = makeRepo();
    const svc = createEscrowService({ escrowRepository: repo as any });

    await svc.createEscrow({
      payerId: PAYER_ID,
      payeeId: PAYEE_ID,
      amountXlm: 10,
      expiresAt: FUTURE,
    });

    expect(dispatchNotification).toHaveBeenCalledTimes(2);
    const calls = vi.mocked(dispatchNotification).mock.calls.map((c) => c[0].userId);
    expect(calls).toContain(PAYER_ID);
    expect(calls).toContain(PAYEE_ID);
  });

  it('notifies both parties on releaseEscrow', async () => {
    const repo = makeRepo();
    const svc = createEscrowService({ escrowRepository: repo as any });

    await svc.releaseEscrow(ESCROW_ID, PAYER_ID, 'user');

    expect(dispatchNotification).toHaveBeenCalledTimes(2);
  });

  it('notifies both parties on cancelEscrow', async () => {
    const repo = makeRepo();
    const svc = createEscrowService({ escrowRepository: repo as any });

    await svc.cancelEscrow(ESCROW_ID, PAYER_ID, 'user');

    expect(dispatchNotification).toHaveBeenCalledTimes(2);
  });
});
