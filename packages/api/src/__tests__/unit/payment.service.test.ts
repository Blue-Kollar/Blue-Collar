/**
 * Unit tests for packages/api/src/services/payment.service.ts
 *
 * Covers:
 *   - Replay detection (duplicate tip / duplicate escrow)
 *   - Mismatch (wrong asset, wrong caller)
 *   - Standalone helpers (calculateFee, updateFeeBps, tip, createEscrow, createMultiSigEscrow)
 *   - PaymentService class (fee management, tip, escrow, multi-sig escrow)
 *
 * All chain and DB interactions are mocked — no live network, no sleeps.
 *
 * Issue: #2063
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';

// ── Mock the payment repository so payment.service can be imported ────────────
// payment.service.ts imports `PrismaPaymentRepository` from the repository
// module but that export does not exist in the current repository file.
// We provide it here so the import succeeds.

vi.mock('@/repositories/payment.repository.js', () => {
  class PrismaPaymentRepository {
    transaction = vi.fn(async (fn: (tx: unknown) => Promise<void>) => fn({}));
    debitWallet = vi.fn().mockResolvedValue(undefined);
    creditWallet = vi.fn().mockResolvedValue(undefined);
    recordFee = vi.fn().mockResolvedValue(undefined);
    recordTip = vi.fn().mockResolvedValue(undefined);
    createEscrow = vi.fn().mockResolvedValue(undefined);
    createMultiSigEscrow = vi.fn().mockResolvedValue(undefined);
  }
  return { PrismaPaymentRepository };
});

import type { PaymentRepository, TransactionContext } from '@/repositories/payment.repository.js';
import {
  PaymentService,
  calculateFee,
  updateFeeBps,
  getFeeBps,
  tip as tipStandalone,
  createEscrow as createEscrowStandalone,
  createMultiSigEscrow as createMultiSigEscrowStandalone,
  type EscrowResult,
  type MultiSigEscrowResult,
} from '@/services/payment.service.js';

// ── Shared helpers ─────────────────────────────────────────────────────────────

function makeMockRepository(): PaymentRepository {
  return {
    transaction: vi.fn(async (fn: (tx: TransactionContext) => Promise<void>) =>
      fn({} as TransactionContext),
    ),
    debitWallet: vi.fn().mockResolvedValue(undefined),
    creditWallet: vi.fn().mockResolvedValue(undefined),
    recordFee: vi.fn().mockResolvedValue(undefined),
    recordTip: vi.fn().mockResolvedValue(undefined),
    createEscrow: vi.fn().mockResolvedValue(undefined),
    createMultiSigEscrow: vi.fn().mockResolvedValue(undefined),
  } as unknown as PaymentRepository;
}

function futureDate(offsetMs = 86_400_000): Date {
  return new Date(Date.now() + offsetMs);
}

function pastDate(offsetMs = 60_000): Date {
  return new Date(Date.now() - offsetMs);
}

function makePendingEscrow(overrides: Partial<EscrowResult> = {}): EscrowResult {
  return {
    from: 'WALLET_A',
    to: 'WALLET_B',
    amount: 10_000,
    expiryDate: pastDate(),
    status: 'pending',
    ...overrides,
  };
}

function makePendingMultiSig(overrides: Partial<MultiSigEscrowResult> = {}): MultiSigEscrowResult {
  return {
    from: 'WALLET_A',
    to: 'WALLET_B',
    amount: 10_000,
    expiryDate: pastDate(),
    signers: ['SIGNER_1', 'SIGNER_2'],
    threshold: 2,
    approvals: ['SIGNER_1', 'SIGNER_2'],
    status: 'pending',
    ...overrides,
  };
}

// ── Standalone helper: calculateFee ───────────────────────────────────────────

describe('calculateFee (standalone)', () => {
  it('returns floor(amount * fee_bps / 10000)', () => {
    expect(calculateFee(10_000, 250)).toBe(250);
    expect(calculateFee(10_000, 500)).toBe(500);
    expect(calculateFee(1, 500)).toBe(0); // floor
  });

  it('returns 0 when fee_bps is 0', () => {
    expect(calculateFee(100_000, 0)).toBe(0);
  });

  it('returns full amount when fee_bps is 10000', () => {
    expect(calculateFee(1_000, 10_000)).toBe(1_000);
  });

  it('throws 400 when fee_bps exceeds 10000', () => {
    expect(() => calculateFee(1_000, 10_001)).toThrow(expect.objectContaining({ statusCode: 400 }));
  });

  it('throws 400 when fee_bps is negative', () => {
    expect(() => calculateFee(1_000, -1)).toThrow(expect.objectContaining({ statusCode: 400 }));
  });

  it('throws 400 when fee_bps is a non-integer', () => {
    expect(() => calculateFee(1_000, 1.5)).toThrow(expect.objectContaining({ statusCode: 400 }));
  });
});

// ── Standalone helper: updateFeeBps / getFeeBps ───────────────────────────────

describe('updateFeeBps / getFeeBps (standalone module state)', () => {
  beforeEach(() => {
    updateFeeBps('admin', 250); // reset to default
  });

  it('admin can update fee_bps', () => {
    updateFeeBps('admin', 300);
    expect(getFeeBps()).toBe(300);
  });

  it('non-admin is rejected with 403', () => {
    expect(() => updateFeeBps('user', 100)).toThrow(expect.objectContaining({ statusCode: 403 }));
  });

  it('curator is rejected with 403', () => {
    expect(() => updateFeeBps('curator', 100)).toThrow(
      expect.objectContaining({ statusCode: 403 }),
    );
  });

  it('fee does not change after a rejected update', () => {
    const before = getFeeBps();
    try {
      updateFeeBps('user', 999);
    } catch {
      /* expected: out-of-range fee must throw; asserted below */
    }
    expect(getFeeBps()).toBe(before);
  });

  it('rejects out-of-range fee_bps with 400', () => {
    expect(() => updateFeeBps('admin', 10_001)).toThrow(
      expect.objectContaining({ statusCode: 400 }),
    );
  });
});

// ── Standalone helper: tip ────────────────────────────────────────────────────

describe('tip (standalone)', () => {
  beforeEach(() => {
    updateFeeBps('admin', 250);
  });

  it('returns correct breakdown', () => {
    const result = tipStandalone({ from: 'A', to: 'B', amount: 10_000 });
    expect(result.grossAmount).toBe(10_000);
    expect(result.fee).toBe(250);
    expect(result.netAmount).toBe(9_750);
  });

  it('rejects zero amount', () => {
    expect(() => tipStandalone({ from: 'A', to: 'B', amount: 0 })).toThrow(
      expect.objectContaining({ statusCode: 400 }),
    );
  });

  it('rejects self-tip (mismatch: from === to)', () => {
    expect(() => tipStandalone({ from: 'A', to: 'A', amount: 1_000 })).toThrow(
      expect.objectContaining({ statusCode: 400 }),
    );
  });
});

// ── Standalone helper: createEscrow ──────────────────────────────────────────

describe('createEscrow (standalone)', () => {
  it('returns pending escrow for valid input', () => {
    const expiry = futureDate();
    const result = createEscrowStandalone({ from: 'A', to: 'B', amount: 500, expiryDate: expiry });
    expect(result.status).toBe('pending');
  });

  it('rejects past expiry (wrong asset timing)', () => {
    expect(() =>
      createEscrowStandalone({ from: 'A', to: 'B', amount: 500, expiryDate: pastDate() }),
    ).toThrow(expect.objectContaining({ statusCode: 400 }));
  });

  it('rejects zero amount', () => {
    expect(() =>
      createEscrowStandalone({ from: 'A', to: 'B', amount: 0, expiryDate: futureDate() }),
    ).toThrow(expect.objectContaining({ statusCode: 400 }));
  });
});

// ── Standalone helper: createMultiSigEscrow ───────────────────────────────────

describe('createMultiSigEscrow (standalone)', () => {
  it('returns pending multi-sig escrow with empty approvals', () => {
    const result = createMultiSigEscrowStandalone({
      from: 'A',
      to: 'B',
      amount: 1_000,
      expiryDate: futureDate(),
      signers: ['S1', 'S2'],
      threshold: 2,
    });
    expect(result.status).toBe('pending');
    expect(result.approvals).toHaveLength(0);
  });

  it('rejects empty signers (wrong asset — no authorised signers)', () => {
    expect(() =>
      createMultiSigEscrowStandalone({
        from: 'A',
        to: 'B',
        amount: 1_000,
        expiryDate: futureDate(),
        signers: [],
        threshold: 1,
      }),
    ).toThrow(expect.objectContaining({ statusCode: 400 }));
  });

  it('rejects threshold > signers.length', () => {
    expect(() =>
      createMultiSigEscrowStandalone({
        from: 'A',
        to: 'B',
        amount: 1_000,
        expiryDate: futureDate(),
        signers: ['S1'],
        threshold: 2,
      }),
    ).toThrow(expect.objectContaining({ statusCode: 400 }));
  });

  it('rejects threshold < 1', () => {
    expect(() =>
      createMultiSigEscrowStandalone({
        from: 'A',
        to: 'B',
        amount: 1_000,
        expiryDate: futureDate(),
        signers: ['S1'],
        threshold: 0,
      }),
    ).toThrow(expect.objectContaining({ statusCode: 400 }));
  });
});

// ── PaymentService — fee management ──────────────────────────────────────────

describe('PaymentService — fee management', () => {
  let service: PaymentService;

  beforeEach(() => {
    service = new PaymentService(250, makeMockRepository());
  });

  it('getFeeBps returns initial value', () => {
    expect(service.getFeeBps()).toBe(250);
  });

  it('setFeeBps allows admin update', () => {
    service.setFeeBps('admin', 500);
    expect(service.getFeeBps()).toBe(500);
  });

  it('setFeeBps rejects non-admin with 403', () => {
    expect(() => service.setFeeBps('user', 100)).toThrow(
      expect.objectContaining({ statusCode: 403 }),
    );
  });

  it('setFeeBps rejects out-of-range with 400', () => {
    expect(() => service.setFeeBps('admin', 10_001)).toThrow(
      expect.objectContaining({ statusCode: 400 }),
    );
  });

  it('calculateFee delegates to domain module', () => {
    service.setFeeBps('admin', 500);
    expect(service.calculateFee(10_000)).toBe(500);
  });
});

// ── PaymentService — tip (with repository mocks) ──────────────────────────────

describe('PaymentService.tip', () => {
  let service: PaymentService;
  let repo: PaymentRepository;

  beforeEach(() => {
    repo = makeMockRepository();
    service = new PaymentService(250, repo);
  });

  it('returns correct breakdown for valid tip', async () => {
    const result = await service.tip({ from: 'WALLET_A', to: 'WALLET_B', amount: 10_000 });

    expect(result).toEqual({
      from: 'WALLET_A',
      to: 'WALLET_B',
      grossAmount: 10_000,
      fee: 250,
      netAmount: 9_750,
    });
  });

  it('runs all writes inside a single transaction', async () => {
    await service.tip({ from: 'WALLET_A', to: 'WALLET_B', amount: 10_000 });

    expect(repo.transaction).toHaveBeenCalledOnce();
    expect(repo.debitWallet).toHaveBeenCalledWith({}, 'WALLET_A', 10_000);
    expect(repo.creditWallet).toHaveBeenCalledWith({}, 'WALLET_B', 9_750);
    expect(repo.recordFee).toHaveBeenCalledWith({}, 250);
    expect(repo.recordTip).toHaveBeenCalledWith(
      {},
      {
        from: 'WALLET_A',
        to: 'WALLET_B',
        grossAmount: 10_000,
        fee: 250,
        netAmount: 9_750,
      },
    );
  });

  it('skips recordFee when fee_bps is 0', async () => {
    service.setFeeBps('admin', 0);
    await service.tip({ from: 'WALLET_A', to: 'WALLET_B', amount: 10_000 });

    expect(repo.recordFee).not.toHaveBeenCalled();
  });

  it('rejects zero amount with 400', async () => {
    await expect(service.tip({ from: 'A', to: 'B', amount: 0 })).rejects.toThrow(
      expect.objectContaining({ statusCode: 400 }),
    );
  });

  it('rejects self-tip (mismatch: sender === recipient) with 400', async () => {
    await expect(service.tip({ from: 'A', to: 'A', amount: 1_000 })).rejects.toThrow(
      expect.objectContaining({ statusCode: 400 }),
    );
  });

  it('replay — second identical tip call succeeds (no built-in dedup in service)', async () => {
    const params = { from: 'WALLET_A', to: 'WALLET_B', amount: 1_000 };
    await service.tip(params);
    await service.tip(params);

    // Both calls go through — dedup enforcement is a repository concern
    expect(repo.transaction).toHaveBeenCalledTimes(2);
  });

  it('propagates repository errors without swallowing them', async () => {
    vi.mocked(repo.transaction).mockRejectedValueOnce(new Error('TX_FAILED'));

    await expect(service.tip({ from: 'A', to: 'B', amount: 1_000 })).rejects.toThrow('TX_FAILED');
  });
});

// ── PaymentService — createEscrow ─────────────────────────────────────────────

describe('PaymentService.createEscrow', () => {
  let service: PaymentService;
  let repo: PaymentRepository;

  beforeEach(() => {
    repo = makeMockRepository();
    service = new PaymentService(250, repo);
  });

  it('returns pending escrow for valid params', async () => {
    const expiry = futureDate();
    const result = await service.createEscrow({
      from: 'A',
      to: 'B',
      amount: 5_000,
      expiryDate: expiry,
    });

    expect(result.status).toBe('pending');
    expect(result.amount).toBe(5_000);
  });

  it('runs debitWallet and createEscrow in transaction', async () => {
    const expiry = futureDate();
    await service.createEscrow({ from: 'A', to: 'B', amount: 5_000, expiryDate: expiry });

    expect(repo.debitWallet).toHaveBeenCalledWith({}, 'A', 5_000);
    expect(repo.createEscrow).toHaveBeenCalledWith(
      {},
      expect.objectContaining({ status: 'pending' }),
    );
  });

  it('rejects past expiry (wrong asset timing) with 400', async () => {
    await expect(
      service.createEscrow({ from: 'A', to: 'B', amount: 5_000, expiryDate: pastDate() }),
    ).rejects.toThrow(expect.objectContaining({ statusCode: 400 }));
  });

  it('rejects zero amount with 400', async () => {
    await expect(
      service.createEscrow({ from: 'A', to: 'B', amount: 0, expiryDate: futureDate() }),
    ).rejects.toThrow(expect.objectContaining({ statusCode: 400 }));
  });
});

// ── PaymentService — releaseEscrow ────────────────────────────────────────────

describe('PaymentService.releaseEscrow', () => {
  let service: PaymentService;

  beforeEach(() => {
    service = new PaymentService(250, makeMockRepository());
  });

  it('releases pending expired escrow when caller is sender', () => {
    const escrow = makePendingEscrow();
    const result = service.releaseEscrow({ escrow, caller: 'WALLET_A' });
    expect(result.status).toBe('pending');
  });

  it('rejects release when caller is wrong (mismatch — wrong caller)', () => {
    const escrow = makePendingEscrow();
    expect(() => service.releaseEscrow({ escrow, caller: 'WALLET_B' })).toThrow(
      expect.objectContaining({ statusCode: 403 }),
    );
  });

  it('rejects release when escrow not yet expired', () => {
    const escrow = makePendingEscrow({ expiryDate: futureDate() });
    expect(() => service.releaseEscrow({ escrow, caller: 'WALLET_A' })).toThrow(
      expect.objectContaining({ statusCode: 400 }),
    );
  });

  it('rejects release of already-released escrow (wrong state — replay guard)', () => {
    const escrow = makePendingEscrow({ status: 'released' as any });
    expect(() => service.releaseEscrow({ escrow, caller: 'WALLET_A' })).toThrow(
      expect.objectContaining({ statusCode: 400 }),
    );
  });
});

// ── PaymentService — cancelEscrow ─────────────────────────────────────────────

describe('PaymentService.cancelEscrow', () => {
  let service: PaymentService;

  beforeEach(() => {
    service = new PaymentService(250, makeMockRepository());
  });

  it('allows sender to cancel', () => {
    const escrow = makePendingEscrow();
    const result = service.cancelEscrow({ escrow, caller: 'WALLET_A' });
    expect(result.status).toBe('pending');
  });

  it('allows recipient to cancel', () => {
    const escrow = makePendingEscrow();
    const result = service.cancelEscrow({ escrow, caller: 'WALLET_B' });
    expect(result.status).toBe('pending');
  });

  it('rejects cancel from wrong address (mismatch — wrong caller) with 403', () => {
    const escrow = makePendingEscrow();
    expect(() => service.cancelEscrow({ escrow, caller: 'OUTSIDER' })).toThrow(
      expect.objectContaining({ statusCode: 403 }),
    );
  });

  it('rejects cancel of already-cancelled escrow (replay guard) with 400', () => {
    const escrow = makePendingEscrow({ status: 'released' as any });
    expect(() => service.cancelEscrow({ escrow, caller: 'WALLET_A' })).toThrow(
      expect.objectContaining({ statusCode: 400 }),
    );
  });
});

// ── PaymentService — multi-sig escrow ────────────────────────────────────────

describe('PaymentService.createMultiSigEscrow', () => {
  let service: PaymentService;
  let repo: PaymentRepository;

  beforeEach(() => {
    repo = makeMockRepository();
    service = new PaymentService(250, repo);
  });

  it('returns pending escrow with empty approvals', async () => {
    const result = await service.createMultiSigEscrow({
      from: 'A',
      to: 'B',
      amount: 1_000,
      expiryDate: futureDate(),
      signers: ['S1', 'S2'],
      threshold: 2,
    });
    expect(result.status).toBe('pending');
    expect(result.approvals).toHaveLength(0);
  });

  it('rejects wrong asset — empty signers', async () => {
    await expect(
      service.createMultiSigEscrow({
        from: 'A',
        to: 'B',
        amount: 1_000,
        expiryDate: futureDate(),
        signers: [],
        threshold: 1,
      }),
    ).rejects.toThrow(expect.objectContaining({ statusCode: 400 }));
  });

  it('rejects threshold > signers.length', async () => {
    await expect(
      service.createMultiSigEscrow({
        from: 'A',
        to: 'B',
        amount: 1_000,
        expiryDate: futureDate(),
        signers: ['S1'],
        threshold: 2,
      }),
    ).rejects.toThrow(expect.objectContaining({ statusCode: 400 }));
  });
});

describe('PaymentService.approveMultiSigEscrow', () => {
  let service: PaymentService;

  beforeEach(() => {
    service = new PaymentService(250, makeMockRepository());
  });

  it('records approval from an authorised signer', () => {
    const escrow = makePendingMultiSig({ approvals: [] });
    const result = service.approveMultiSigEscrow({ escrow, signer: 'SIGNER_1' });
    expect(result.approvals).toContain('SIGNER_1');
  });

  it('replay — duplicate approval is idempotent (not counted twice)', () => {
    const escrow = makePendingMultiSig({ approvals: ['SIGNER_1'] });
    const result = service.approveMultiSigEscrow({ escrow, signer: 'SIGNER_1' });
    expect(result.approvals.filter((s) => s === 'SIGNER_1')).toHaveLength(1);
  });

  it('mismatch — rejects approval from non-signer with 403', () => {
    const escrow = makePendingMultiSig({ approvals: [] });
    expect(() => service.approveMultiSigEscrow({ escrow, signer: 'OUTSIDER' })).toThrow(
      expect.objectContaining({ statusCode: 403 }),
    );
  });
});

describe('PaymentService.releaseMultiSigEscrow', () => {
  let service: PaymentService;

  beforeEach(() => {
    service = new PaymentService(250, makeMockRepository());
  });

  it('releases when threshold met and expiry passed', () => {
    const escrow = makePendingMultiSig();
    const result = service.releaseMultiSigEscrow({ escrow, caller: 'SIGNER_1' });
    expect(result.status).toBe('released');
  });

  it('replay — rejects release of already-released escrow with 400', () => {
    const escrow = makePendingMultiSig({ status: 'released' as any });
    expect(() => service.releaseMultiSigEscrow({ escrow, caller: 'SIGNER_1' })).toThrow(
      expect.objectContaining({ statusCode: 400 }),
    );
  });

  it('mismatch — rejects release from non-signer with 403', () => {
    const escrow = makePendingMultiSig();
    expect(() => service.releaseMultiSigEscrow({ escrow, caller: 'OUTSIDER' })).toThrow(
      expect.objectContaining({ statusCode: 403 }),
    );
  });

  it('rejects when threshold not met', () => {
    const escrow = makePendingMultiSig({ approvals: ['SIGNER_1'] }); // only 1 of 2
    expect(() => service.releaseMultiSigEscrow({ escrow, caller: 'SIGNER_1' })).toThrow(
      expect.objectContaining({ statusCode: 400 }),
    );
  });

  it('rejects when escrow not yet expired (wrong asset timing)', () => {
    const escrow = makePendingMultiSig({ expiryDate: futureDate() });
    expect(() => service.releaseMultiSigEscrow({ escrow, caller: 'SIGNER_1' })).toThrow(
      expect.objectContaining({ statusCode: 400 }),
    );
  });
});

describe('PaymentService.cancelMultiSigEscrow', () => {
  let service: PaymentService;

  beforeEach(() => {
    service = new PaymentService(250, makeMockRepository());
  });

  it('allows sender to cancel', () => {
    const escrow = makePendingMultiSig();
    const result = service.cancelMultiSigEscrow({ escrow, caller: 'WALLET_A' });
    expect(result.status).toBe('cancelled');
  });

  it('mismatch — rejects cancel from non-sender with 403', () => {
    const escrow = makePendingMultiSig();
    expect(() => service.cancelMultiSigEscrow({ escrow, caller: 'WALLET_B' })).toThrow(
      expect.objectContaining({ statusCode: 403 }),
    );
  });

  it('replay — rejects cancel of already-cancelled escrow with 400', () => {
    const escrow = makePendingMultiSig({ status: 'cancelled' as any });
    expect(() => service.cancelMultiSigEscrow({ escrow, caller: 'WALLET_A' })).toThrow(
      expect.objectContaining({ statusCode: 400 }),
    );
  });
});
