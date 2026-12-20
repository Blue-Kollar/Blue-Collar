import { Request, Response } from 'express';
import * as indexerService from '@/services/indexer.service.js';
import { AppError, ErrorCode } from '@/utils/app-error.js';
import { catchAsync } from '@/utils/catch-async.js';

/**
 * Prisma returns `BigInt` columns (ledger) as JS bigint, which JSON.stringify
 * cannot encode. Convert them to decimal strings so responses serialise instead
 * of failing with a 500.
 */
function toJsonSafe<T>(value: T): T {
  return JSON.parse(
    JSON.stringify(value, (_key, v: unknown) => (typeof v === 'bigint' ? v.toString() : v)),
  ) as T;
}

/**
 * GET /api/events?contractId=...&eventName=...&limit=50&offset=0
 * Query indexed contract events
 */
export const queryEvents = catchAsync(async (req: Request, res: Response) => {
  const { contractId, eventName, limit = '50', offset = '0' } = req.query;

  if (!contractId) {
    throw new AppError('contractId is required', 400, true, ErrorCode.VALIDATION_ERROR);
  }

  const result = await indexerService.queryEvents(
    contractId as string,
    eventName as string | undefined,
    parseInt(limit as string),
    parseInt(offset as string),
  );

  res.json({
    status: 'success',
    code: 200,
    data: toJsonSafe(result),
  });
});

/**
 * GET /api/events/worker-registrations/:contractId/:ownerAddress
 * Get worker registration events by owner address
 */
export const getWorkerRegistrations = catchAsync(async (req: Request, res: Response) => {
  const { contractId, ownerAddress } = req.params;

  const events = await indexerService.getWorkerRegistrationEvents(contractId!, ownerAddress!);

  res.json({
    status: 'success',
    code: 200,
    data: toJsonSafe(events),
  });
});

/**
 * GET /api/events/cursor/:contractId
 * Get current indexer cursor position
 */
export const getCursor = catchAsync(async (req: Request, res: Response) => {
  const { contractId } = req.params;

  const cursor = await indexerService.getOrCreateCursor(contractId!);

  res.json({
    status: 'success',
    code: 200,
    data: toJsonSafe(cursor),
  });
});
