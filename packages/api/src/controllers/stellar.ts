import { WorkerResource } from '@/resources/index.js';
import * as stellarService from '@/services/stellar.service.js';
import { AppError, ErrorCode } from '@/utils/app-error.js';
import { catchAsync } from '@/utils/catch-async.js';
import type { Request, Response } from 'express';

export const registerOnChain = catchAsync(async (req: Request, res: Response) => {
  const { contractId } = req.body;
  if (!contractId) {
    throw new AppError('contractId is required', 400, true, ErrorCode.VALIDATION_ERROR);
  }
  const worker = await stellarService.registerOnChain(req.params.id!, contractId);
  return res.json({
    data: WorkerResource(worker as unknown as Parameters<typeof WorkerResource>[0]),
    status: 'success',
    code: 200,
  });
});
