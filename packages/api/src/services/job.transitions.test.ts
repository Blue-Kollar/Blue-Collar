import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createJobService } from './job.service.js';
import { dispatchNotification } from './notification.service.js';
import type { JobServiceDeps } from '../container/types.js';

vi.mock('../repositories/job.repository.js', () => ({ jobRepository: {} }));
vi.mock('./notification.service.js', () => ({ dispatchNotification: vi.fn(async () => {}) }));

function setup(status: string) {
  const job = { id: 'job', postedById: 'owner', title: 'Painting', status };
  const application = { id: 'app', jobId: job.id, workerId: 'worker', status: 'pending', job };
  const tx = {
    findById: vi.fn().mockResolvedValue(job),
    findApplication: vi.fn().mockResolvedValue(application),
    updateApplication: vi.fn().mockResolvedValue({ ...application, status: 'accepted' }),
    update: vi.fn().mockResolvedValue({ ...job, status: 'filled' }),
    findWorkerById: vi.fn().mockResolvedValue({ curatorId: 'curator' }),
  };
  const transaction = vi.fn(async (run: (client: typeof tx) => Promise<unknown>) => run(tx));
  const service = createJobService({
    jobRepository: { transaction } as unknown as JobServiceDeps['jobRepository'],
  });
  const accept = () => service.updateApplicationStatus('job', 'app', 'owner', 'accepted');
  return { tx, transaction, accept };
}

describe('job transitions on acceptance', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('accepts the application and fills the job in one transaction', async () => {
    const { tx, transaction, accept } = setup('open');
    await expect(accept()).resolves.toMatchObject({ id: 'app', status: 'accepted' });
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(tx.updateApplication).toHaveBeenCalledWith('app', { status: 'accepted' });
    expect(tx.update).toHaveBeenCalledWith('job', { status: 'filled' });
    expect(dispatchNotification).toHaveBeenCalledTimes(1);
  });

  it.each(['closed', 'expired', 'filled'])('prevents acceptance on a %s job', async (status) => {
    const { tx, accept } = setup(status);
    await expect(accept()).rejects.toMatchObject({ statusCode: 400 });
    expect(tx.updateApplication).not.toHaveBeenCalled();
    expect(tx.update).not.toHaveBeenCalled();
    expect(dispatchNotification).not.toHaveBeenCalled();
  });

  it('does not notify the worker if commit fails after both writes', async () => {
    const { transaction, tx, accept } = setup('open');
    transaction.mockImplementationOnce(async (run) => {
      await run(tx);
      throw new Error('commit failed');
    });
    await expect(accept()).rejects.toThrow('commit failed');
    expect(tx.updateApplication).toHaveBeenCalledOnce();
    expect(tx.update).toHaveBeenCalledOnce();
    expect(dispatchNotification).not.toHaveBeenCalled();
  });
});
