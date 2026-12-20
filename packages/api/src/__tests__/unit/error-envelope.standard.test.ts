// Closes #2022

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ZodError, z } from 'zod';
import type { Request, Response, NextFunction } from 'express';

vi.mock('../../monitoring/tracing.js', () => ({
  getTraceId: vi.fn(() => undefined),
}));

vi.mock('../../config/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() },
}));

import { errorHandler, notFoundHandler } from '../../middleware/error-handler.js';
import { AppError } from '../../utils/app-error.js';
import { ErrorCode } from '../../utils/app-error.js';

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeReq(overrides: Record<string, unknown> = {}) {
  return { method: 'GET', url: '/api/v1/things', headers: {}, ...overrides } as unknown as Request;
}

function makeRes() {
  const res: Record<string, unknown> = {};
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  return res as unknown as Response & {
    status: ReturnType<typeof vi.fn>;
    json: ReturnType<typeof vi.fn>;
  };
}

const next = vi.fn() as unknown as NextFunction;

function bodyOf(res: { json: ReturnType<typeof vi.fn> }) {
  return res.json.mock.calls[0]?.[0] as Record<string, unknown>;
}

beforeEach(() => {
  vi.clearAllMocks();
});

// ── Single envelope shape ─────────────────────────────────────────────────────

describe('error envelope: shape', () => {
  it('every AppError response uses the same top-level keys', () => {
    const res = makeRes();
    errorHandler(
      new AppError('Nope', 403, true, ErrorCode.FORBIDDEN),
      makeReq({ id: 'req-shape' }),
      res,
      next,
    );

    expect(Object.keys(bodyOf(res)).sort()).toEqual([
      'code',
      'errorCode',
      'message',
      'status',
      'traceId',
    ]);
    expect(bodyOf(res)).toMatchObject({
      status: 'error',
      message: 'Nope',
      code: 403,
      errorCode: ErrorCode.FORBIDDEN,
    });
  });

  it('generic errors use the same envelope and hide internal messages', () => {
    const res = makeRes();
    errorHandler(new Error('db password leaked here'), makeReq(), res, next);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(bodyOf(res)).toMatchObject({ status: 'error', code: 500 });
    expect(bodyOf(res).message).not.toContain('db password');
    expect(typeof bodyOf(res).errorCode).toBe('string');
  });

  it('omits details when the error carries none', () => {
    const res = makeRes();
    errorHandler(new AppError('Plain', 400), makeReq(), res, next);

    expect(bodyOf(res)).not.toHaveProperty('details');
  });

  it('includes details when an AppError supplies them', () => {
    const res = makeRes();
    errorHandler(
      new AppError('Bad field', 422, true, ErrorCode.VALIDATION_ERROR, { field: 'email' }),
      makeReq(),
      res,
      next,
    );

    expect(bodyOf(res).details).toEqual({ field: 'email' });
  });
});

// ── Request correlation ───────────────────────────────────────────────────────

describe('error envelope: traceId', () => {
  it('uses req.id when present', () => {
    const res = makeRes();
    errorHandler(new AppError('x', 400), makeReq({ id: 'req-123' }), res, next);

    expect(bodyOf(res).traceId).toBe('req-123');
  });

  it('falls back to the x-request-id header', () => {
    const res = makeRes();
    errorHandler(
      new AppError('x', 400),
      makeReq({ headers: { 'x-request-id': 'hdr-9' } }),
      res,
      next,
    );

    expect(bodyOf(res).traceId).toBe('hdr-9');
  });
});

// ── Validation and not-found mapping ──────────────────────────────────────────

describe('error envelope: mapped errors', () => {
  it('maps a ZodError to 400 with flattened issues', () => {
    const schema = z.object({ email: z.string().email() });
    const parsed = schema.safeParse({ email: 'nope' });
    if (parsed.success) throw new Error('expected validation failure');

    const res = makeRes();
    errorHandler(parsed.error as ZodError, makeReq(), res, next);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(bodyOf(res)).toMatchObject({ status: 'error', code: 400 });
    expect(bodyOf(res)).toHaveProperty('details');
  });

  it('notFoundHandler forwards a 404 AppError to the error pipeline', () => {
    notFoundHandler(makeReq({ method: 'POST', url: '/missing' }), makeRes(), next);

    const forwarded = (next as unknown as ReturnType<typeof vi.fn>).mock.calls[0]?.[0];
    expect(forwarded).toBeInstanceOf(AppError);
    expect(forwarded.statusCode).toBe(404);
    expect(forwarded.errorCode).toBe(ErrorCode.NOT_FOUND);
  });

  it('the not-found error renders through errorHandler with the standard envelope', () => {
    let captured: unknown;
    notFoundHandler(makeReq({ method: 'GET', url: '/missing' }), makeRes(), (err?: unknown) => {
      captured = err;
    });

    const res = makeRes();
    errorHandler(captured, makeReq(), res, next);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(bodyOf(res)).toMatchObject({
      status: 'error',
      code: 404,
      errorCode: ErrorCode.NOT_FOUND,
    });
  });
});
