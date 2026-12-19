import { describe, expect, it, vi } from 'vitest';
import { PaymentService } from './payment.service.js';
import type { PaymentRepository } from '../repositories/payment.repository.js';

vi.mock('../repositories/payment.repository.js', () => ({
  PrismaPaymentRepository: class {},
}));

// The proposed transactionHash input distinguishes retries from equal-value payments.
const tip = { from: 'alice', to: 'bob', amount: 1000, transactionHash: 'a'.repeat(64) };
const receipt = { from: 'alice', to: 'bob', grossAmount: 1000, fee: 25, netAmount: 975 };

function setup() {
  const repo = {
    transaction: vi.fn(async (run: (tx: object) => Promise<unknown>) => run({})),
    debitWallet: vi.fn(),
    creditWallet: vi.fn(),
    recordFee: vi.fn(),
    recordTip: vi.fn(),
  };
  const service = new PaymentService(250, repo as unknown as PaymentRepository);
  return { service, repo };
}

describe('tip idempotency', () => {
  it('validates before persistence and leaves the hash available for a corrected request', async () => {
    const { service, repo } = setup();
    const invalid = { ...tip, amount: 0 };
    await expect(service.tip(invalid)).rejects.toMatchObject({ statusCode: 400 });
    expect(repo.transaction).not.toHaveBeenCalled();
    await expect(service.tip(tip)).resolves.toEqual(receipt);
    expect(repo.recordTip).toHaveBeenCalledOnce();
  });

  it.each(['sequential', 'concurrent'])(
    'posts one set of ledger entries for %s retries',
    async (mode) => {
      const { service, repo } = setup();
      const first = service.tip(tip);
      if (mode === 'sequential') await first;
      await expect(Promise.all([first, service.tip({ ...tip })])).resolves.toEqual([
        receipt,
        receipt,
      ]);
      expect(repo.debitWallet).toHaveBeenCalledOnce();
      expect(repo.creditWallet).toHaveBeenCalledOnce();
      expect(repo.recordFee).toHaveBeenCalledOnce();
      expect(repo.recordTip).toHaveBeenCalledOnce();
    },
  );

  it('persists separate hashes for otherwise identical tips', async () => {
    const { service, repo } = setup();
    const second = { ...tip, transactionHash: 'b'.repeat(64) };
    await service.tip(tip);
    await service.tip(second);
    expect(repo.debitWallet).toHaveBeenCalledTimes(2);
    expect(repo.recordTip.mock.calls.map(([, row]) => row.transactionHash)).toEqual([
      tip.transactionHash,
      second.transactionHash,
    ]);
  });
});
