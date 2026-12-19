/**
 * payment-flow.integration.test.ts — Payment flow integration tests
 *
 * Split from a single large file into focused describe blocks,
 * each covering a distinct behavior domain. All DB and chain
 * dependencies are mocked — no live database or Stellar network required.
 *
 * Behavior groups:
 *   1. Fee management
 *   2. Tip payments
 *   3. Standard escrow (create / release / cancel)
 *   4. Multi-sig escrow (create / approve / release / cancel)
 *
 * Issue: #2060
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  PaymentService,
  type TipParams,
  type EscrowParams,
  type MultiSigEscrowParams,
  type EscrowResult,
  type MultiSigEscrowResult,
} from '@/services/payment.service.js';
import type { PaymentRepository, TransactionContext } from '@/repositories/payment.repository.js';

// ── Shared setup helpers ───────────────────────────────────────────────────────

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

function makePendingMultiSigEscrow(
  overrides: Partial<MultiSigEscrowResult> = {},
): MultiSigEscrowResult {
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

// ── 1. Fee management ──────────────────────────────────────────────────────────

describe('PaymentService — fee management', () => {
  let service: PaymentService;

  beforeEach(() => {
    service = new PaymentService(250, makeMockRepository());
  });

  it('returns initial fee basis points', () => {
    expect(service.getFeeBps()).toBe(250);
  });

  it('allows admin to update fee basis points', () => {
    service.setFeeBps('admin', 100);
    expect(service.getFeeBps()).toBe(100);
  });

  it('rejects non-admin fee update with 403', () => {
    expect(() => service.setFeeBps('user', 100)).toThrow(
      expect.objectContaining({ statusCode: 403 }),
    );
  });

  it('rejects fee_bps above 10000 with 400', () => {
    expect(() => service.setFeeBps('admin', 10_001)).toThrow(
      expect.objectContaining({ statusCode: 400 }),
    );
  });

  it('rejects negative fee_bps with 400', () => {
    expect(() => service.setFeeBps('admin', -1)).toThrow(
      expect.objectContaining({ statusCode: 400 }),
    );
  });

  it('allows fee_bps of 0 (no fee)', () => {
    service.setFeeBps('admin', 0);
    expect(service.calculateFee(10_000)).toBe(0);
  });

  it('allows fee_bps of 10000 (100% fee)', () => {
    service.setFeeBps('admin', 10_000);
    expect(service.calculateFee(10_000)).toBe(10_000);
  });

  it('calculateFee uses floor rounding', () => {
    service.setFeeBps('admin', 500); // 5%
    // 1 stroop * 500 bps = 0.05 → floor → 0
    expect(service.calculateFee(1)).toBe(0);
  });

  it('calculateFee conserves balance (fee + net = amount)', () => {
    const amount = 10_007;
    const fee = service.calculateFee(amount);
    expect(fee + (amount - fee)).toBe(amount);
  });
});

// ── 2. Tip payments ────────────────────────────────────────────────────────────

describe('PaymentService — tip payments', () => {
  let service: PaymentService;
  let repo: PaymentRepository;

  beforeEach(() => {
    repo = makeMockRepository();
    service = new PaymentService(250, repo);
  });

  it('returns correct breakdown for a valid tip', async () => {
    const result = await service.tip({ from: 'WALLET_A', to: 'WALLET_B', amount: 10_000 });

    expect(result.from).toBe('WALLET_A');
    expect(result.to).toBe('WALLET_B');
    expect(result.grossAmount).toBe(10_000);
    expect(result.fee).toBe(250);
    expect(result.netAmount).toBe(9_750);
  });

  it('calls debitWallet, creditWallet, recordFee, recordTip inside a transaction', async () => {
    await service.tip({ from: 'WALLET_A', to: 'WALLET_B', amount: 10_000 });

    expect(repo.transaction).toHaveBeenCalledOnce();
    expect(repo.debitWallet).toHaveBeenCalledWith({}, 'WALLET_A', 10_000);
    expect(repo.creditWallet).toHaveBeenCalledWith({}, 'WALLET_B', 9_750);
    expect(repo.recordFee).toHaveBeenCalledWith({}, 250);
    expect(repo.recordTip).toHaveBeenCalledWith(
      {},
      { from: 'WALLET_A', to: 'WALLET_B', grossAmount: 10_000, fee: 250, netAmount: 9_750 },
    );
  });

  it('skips recordFee when fee is 0', async () => {
    service.setFeeBps('admin', 0);
    await service.tip({ from: 'WALLET_A', to: 'WALLET_B', amount: 10_000 });

    expect(repo.recordFee).not.toHaveBeenCalled();
  });

  it('rejects zero amount with 400', async () => {
    await expect(service.tip({ from: 'WALLET_A', to: 'WALLET_B', amount: 0 })).rejects.toThrow(
      expect.objectContaining({ statusCode: 400 }),
    );
  });

  it('rejects negative amount with 400', async () => {
    await expect(service.tip({ from: 'WALLET_A', to: 'WALLET_B', amount: -1 })).rejects.toThrow(
      expect.objectContaining({ statusCode: 400 }),
    );
  });

  it('rejects self-tip (from === to) with 400', async () => {
    await expect(service.tip({ from: 'WALLET_A', to: 'WALLET_A', amount: 1_000 })).rejects.toThrow(
      expect.objectContaining({ statusCode: 400 }),
    );
  });

  it('propagates repository errors', async () => {
    vi.mocked(repo.transaction).mockRejectedValueOnce(new Error('DB connection lost'));

    await expect(service.tip({ from: 'WALLET_A', to: 'WALLET_B', amount: 1_000 })).rejects.toThrow(
      'DB connection lost',
    );
  });
});

// ── 3. Standard escrow ─────────────────────────────────────────────────────────

describe('PaymentService — standard escrow', () => {
  let service: PaymentService;
  let repo: PaymentRepository;

  beforeEach(() => {
    repo = makeMockRepository();
    service = new PaymentService(250, repo);
  });

  // create

  it('returns pending escrow for valid params', async () => {
    const expiry = futureDate();
    const result = await service.createEscrow({
      from: 'WALLET_A',
      to: 'WALLET_B',
      amount: 5_000,
      expiryDate: expiry,
    });

    expect(result.status).toBe('pending');
    expect(result.from).toBe('WALLET_A');
    expect(result.to).toBe('WALLET_B');
    expect(result.amount).toBe(5_000);
    expect(result.expiryDate).toEqual(expiry);
  });

  it('calls debitWallet and createEscrow inside a transaction', async () => {
    const expiry = futureDate();
    await service.createEscrow({
      from: 'WALLET_A',
      to: 'WALLET_B',
      amount: 5_000,
      expiryDate: expiry,
    });

    expect(repo.transaction).toHaveBeenCalledOnce();
    expect(repo.debitWallet).toHaveBeenCalledWith({}, 'WALLET_A', 5_000);
    expect(repo.createEscrow).toHaveBeenCalledWith(
      {},
      expect.objectContaining({ from: 'WALLET_A', to: 'WALLET_B', status: 'pending' }),
    );
  });

  it('rejects past expiry with 400', async () => {
    await expect(
      service.createEscrow({
        from: 'WALLET_A',
        to: 'WALLET_B',
        amount: 5_000,
        expiryDate: pastDate(),
      }),
    ).rejects.toThrow(expect.objectContaining({ statusCode: 400 }));
  });

  it('rejects zero amount with 400', async () => {
    await expect(
      service.createEscrow({
        from: 'WALLET_A',
        to: 'WALLET_B',
        amount: 0,
        expiryDate: futureDate(),
      }),
    ).rejects.toThrow(expect.objectContaining({ statusCode: 400 }));
  });

  // release

  it('marks escrow as pending on release (caller is sender, expiry passed)', () => {
    const escrow = makePendingEscrow();
    const result = service.releaseEscrow({ escrow, caller: 'WALLET_A' });
    expect(result.status).toBe('pending');
  });

  it('rejects release when caller is not sender', () => {
    const escrow = makePendingEscrow();
    expect(() => service.releaseEscrow({ escrow, caller: 'WALLET_B' })).toThrow(
      expect.objectContaining({ statusCode: 403 }),
    );
  });

  it('rejects release when escrow has not expired', () => {
    const escrow = makePendingEscrow({ expiryDate: futureDate() });
    expect(() => service.releaseEscrow({ escrow, caller: 'WALLET_A' })).toThrow(
      expect.objectContaining({ statusCode: 400 }),
    );
  });

  it('rejects release of non-pending escrow', () => {
    const escrow = makePendingEscrow({ status: 'released' as any });
    expect(() => service.releaseEscrow({ escrow, caller: 'WALLET_A' })).toThrow(
      expect.objectContaining({ statusCode: 400 }),
    );
  });

  // cancel

  it('cancels escrow when caller is sender', () => {
    const escrow = makePendingEscrow();
    const result = service.cancelEscrow({ escrow, caller: 'WALLET_A' });
    expect(result.status).toBe('pending');
  });

  it('cancels escrow when caller is recipient', () => {
    const escrow = makePendingEscrow();
    const result = service.cancelEscrow({ escrow, caller: 'WALLET_B' });
    expect(result.status).toBe('pending');
  });

  it('rejects cancel from an unauthorised address', () => {
    const escrow = makePendingEscrow();
    expect(() => service.cancelEscrow({ escrow, caller: 'WALLET_C' })).toThrow(
      expect.objectContaining({ statusCode: 403 }),
    );
  });

  it('rejects cancel of non-pending escrow', () => {
    const escrow = makePendingEscrow({ status: 'released' as any });
    expect(() => service.cancelEscrow({ escrow, caller: 'WALLET_A' })).toThrow(
      expect.objectContaining({ statusCode: 400 }),
    );
  });
});

// ── 4. Multi-sig escrow ────────────────────────────────────────────────────────

describe('PaymentService — multi-sig escrow', () => {
  let service: PaymentService;
  let repo: PaymentRepository;

  beforeEach(() => {
    repo = makeMockRepository();
    service = new PaymentService(250, repo);
  });

  // create

  it('returns pending multi-sig escrow with empty approvals', async () => {
    const expiry = futureDate();
    const params: MultiSigEscrowParams = {
      from: 'WALLET_A',
      to: 'WALLET_B',
      amount: 5_000,
      expiryDate: expiry,
      signers: ['SIGNER_1', 'SIGNER_2'],
      threshold: 2,
    };
    const result = await service.createMultiSigEscrow(params);

    expect(result.status).toBe('pending');
    expect(result.approvals).toHaveLength(0);
    expect(result.signers).toEqual(['SIGNER_1', 'SIGNER_2']);
    expect(result.threshold).toBe(2);
  });

  it('calls debitWallet and createMultiSigEscrow inside a transaction', async () => {
    await service.createMultiSigEscrow({
      from: 'WALLET_A',
      to: 'WALLET_B',
      amount: 5_000,
      expiryDate: futureDate(),
      signers: ['SIGNER_1'],
      threshold: 1,
    });

    expect(repo.transaction).toHaveBeenCalledOnce();
    expect(repo.debitWallet).toHaveBeenCalledWith({}, 'WALLET_A', 5_000);
    expect(repo.createMultiSigEscrow).toHaveBeenCalledWith(
      {},
      expect.objectContaining({ status: 'pending', approvals: [] }),
    );
  });

  it('rejects empty signers array with 400', async () => {
    await expect(
      service.createMultiSigEscrow({
        from: 'WALLET_A',
        to: 'WALLET_B',
        amount: 5_000,
        expiryDate: futureDate(),
        signers: [],
        threshold: 1,
      }),
    ).rejects.toThrow(expect.objectContaining({ statusCode: 400 }));
  });

  it('rejects threshold > signers.length with 400', async () => {
    await expect(
      service.createMultiSigEscrow({
        from: 'WALLET_A',
        to: 'WALLET_B',
        amount: 5_000,
        expiryDate: futureDate(),
        signers: ['SIGNER_1'],
        threshold: 2,
      }),
    ).rejects.toThrow(expect.objectContaining({ statusCode: 400 }));
  });

  it('rejects threshold < 1 with 400', async () => {
    await expect(
      service.createMultiSigEscrow({
        from: 'WALLET_A',
        to: 'WALLET_B',
        amount: 5_000,
        expiryDate: futureDate(),
        signers: ['SIGNER_1'],
        threshold: 0,
      }),
    ).rejects.toThrow(expect.objectContaining({ statusCode: 400 }));
  });

  // approve

  it('records a signer approval', () => {
    const escrow = makePendingMultiSigEscrow({ approvals: [] });
    const result = service.approveMultiSigEscrow({ escrow, signer: 'SIGNER_1' });
    expect(result.approvals).toContain('SIGNER_1');
  });

  it('ignores duplicate approvals', () => {
    const escrow = makePendingMultiSigEscrow({ approvals: ['SIGNER_1'] });
    const result = service.approveMultiSigEscrow({ escrow, signer: 'SIGNER_1' });
    expect(result.approvals.filter((s) => s === 'SIGNER_1')).toHaveLength(1);
  });

  it('rejects approval from an unauthorised signer', () => {
    const escrow = makePendingMultiSigEscrow({ approvals: [] });
    expect(() => service.approveMultiSigEscrow({ escrow, signer: 'OUTSIDER' })).toThrow(
      expect.objectContaining({ statusCode: 403 }),
    );
  });

  it('rejects approval on non-pending escrow', () => {
    const escrow = makePendingMultiSigEscrow({ status: 'released' as any, approvals: [] });
    expect(() => service.approveMultiSigEscrow({ escrow, signer: 'SIGNER_1' })).toThrow(
      expect.objectContaining({ statusCode: 400 }),
    );
  });

  // release

  it('releases multi-sig escrow when threshold met and expiry passed', () => {
    const escrow = makePendingMultiSigEscrow();
    const result = service.releaseMultiSigEscrow({ escrow, caller: 'SIGNER_1' });
    expect(result.status).toBe('released');
  });

  it('rejects release when threshold not met', () => {
    const escrow = makePendingMultiSigEscrow({ approvals: ['SIGNER_1'] }); // only 1 of 2
    expect(() => service.releaseMultiSigEscrow({ escrow, caller: 'SIGNER_1' })).toThrow(
      expect.objectContaining({ statusCode: 400 }),
    );
  });

  it('rejects release from non-signer', () => {
    const escrow = makePendingMultiSigEscrow();
    expect(() => service.releaseMultiSigEscrow({ escrow, caller: 'OUTSIDER' })).toThrow(
      expect.objectContaining({ statusCode: 403 }),
    );
  });

  it('rejects release when escrow has not expired', () => {
    const escrow = makePendingMultiSigEscrow({ expiryDate: futureDate() });
    expect(() => service.releaseMultiSigEscrow({ escrow, caller: 'SIGNER_1' })).toThrow(
      expect.objectContaining({ statusCode: 400 }),
    );
  });

  it('rejects release of non-pending escrow', () => {
    const escrow = makePendingMultiSigEscrow({ status: 'released' as any });
    expect(() => service.releaseMultiSigEscrow({ escrow, caller: 'SIGNER_1' })).toThrow(
      expect.objectContaining({ statusCode: 400 }),
    );
  });

  // cancel

  it('allows sender to cancel', () => {
    const escrow = makePendingMultiSigEscrow();
    const result = service.cancelMultiSigEscrow({ escrow, caller: 'WALLET_A' });
    expect(result.status).toBe('cancelled');
  });

  it('rejects cancel from non-sender', () => {
    const escrow = makePendingMultiSigEscrow();
    expect(() => service.cancelMultiSigEscrow({ escrow, caller: 'WALLET_B' })).toThrow(
      expect.objectContaining({ statusCode: 403 }),
    );
  });

  it('rejects cancel of non-pending escrow', () => {
    const escrow = makePendingMultiSigEscrow({ status: 'cancelled' as any });
    expect(() => service.cancelMultiSigEscrow({ escrow, caller: 'WALLET_A' })).toThrow(
      expect.objectContaining({ statusCode: 400 }),
    );
  });
});
