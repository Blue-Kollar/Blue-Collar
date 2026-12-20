import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createEscrowService } from './escrow.service.js';
import { dispatchNotification } from './notification.service.js';

vi.mock('./notification.service.js', () => ({
  dispatchNotification: vi.fn().mockResolvedValue(undefined),
}));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(dispatchNotification).mockResolvedValue(undefined);
});

describe('escrow orchestration boundaries', () => {
  it('does not make a direct chain request when activating a confirmed escrow', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const record = { id: 'escrow-1', payerId: 'payer', payeeId: 'payee', status: 'pending' };
    const repo = {
      findEscrow: vi.fn().mockResolvedValue(record),
      updateEscrow: vi.fn().mockResolvedValue({ ...record, status: 'active', txId: 'tx-1' }),
    };
    try {
      const service = createEscrowService({ escrowRepository: repo as any });
      await service.activateEscrow('escrow-1', 'tx-1', 'payer', 'user');

      expect(fetchSpy).not.toHaveBeenCalled();
      expect(repo.updateEscrow).toHaveBeenCalledWith('escrow-1', {
        status: 'active',
        txId: 'tx-1',
      });
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('propagates a failed escrow transition inside the dispute transaction without notifying parties', async () => {
    const chainFailure = new Error('escrow transition failed');
    const tx = {
      updateDispute: vi.fn().mockResolvedValue({ id: 'dispute-1', status: 'resolved' }),
      updateEscrow: vi.fn().mockRejectedValue(chainFailure),
      createAuditLog: vi.fn(),
    };
    const repo = {
      findDispute: vi.fn().mockResolvedValue({
        id: 'dispute-1',
        escrowId: 'escrow-1',
        escrow: { payerId: 'payer', payeeId: 'payee' },
      }),
      transaction: vi.fn((operation: (repository: typeof tx) => Promise<unknown>) => operation(tx)),
    };
    const service = createEscrowService({ escrowRepository: repo as any });

    await expect(service.resolveEscrowDispute('dispute-1', 'admin', 'resolved')).rejects.toBe(
      chainFailure,
    );

    expect(repo.transaction).toHaveBeenCalledOnce();
    expect(tx.updateDispute).toHaveBeenCalledWith(
      'dispute-1',
      expect.objectContaining({ status: 'resolved' }),
    );
    expect(tx.updateEscrow).toHaveBeenCalledWith(
      'escrow-1',
      expect.objectContaining({ status: 'released' }),
    );
    expect(tx.createAuditLog).not.toHaveBeenCalled();
    expect(dispatchNotification).not.toHaveBeenCalled();
  });
});
