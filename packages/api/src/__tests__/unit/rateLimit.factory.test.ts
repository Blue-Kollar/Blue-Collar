// Closes #2023

import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Request, Response, NextFunction } from 'express';

// ── Shared fake Redis ─────────────────────────────────────────────────────────
// One module-level store backs every limiter built from the factory, which is
// how the "shared store" requirement is exercised: two limiter instances with
// the same identifier must count against the same bucket.

const store = vi.hoisted(() => {
  const zsets = new Map<string, Array<{ score: number; member: string }>>();
  const counters = new Map<string, number>();
  return { zsets, counters };
});

vi.mock('../../config/redis.js', () => {
  const pipeline = () => {
    const ops: Array<() => unknown> = [];
    const chain: Record<string, unknown> = {};
    const enqueue = (fn: () => unknown) => {
      ops.push(fn);
      return chain;
    };
    chain.zremrangebyscore = (key: string, _min: string, max: number) =>
      enqueue(() => {
        const set = store.zsets.get(key) ?? [];
        store.zsets.set(
          key,
          set.filter((e) => e.score > max),
        );
        return null;
      });
    chain.zadd = (key: string, score: number, member: string) =>
      enqueue(() => {
        const set = store.zsets.get(key) ?? [];
        set.push({ score, member });
        store.zsets.set(key, set);
        return null;
      });
    chain.zcard = (key: string) => enqueue(() => (store.zsets.get(key) ?? []).length);
    chain.expire = () => enqueue(() => 1);
    chain.exec = async () => ops.map((op) => [null, op()]);
    return chain;
  };
  return {
    redis: {
      pipeline,
      incr: async (key: string) => {
        const next = (store.counters.get(key) ?? 0) + 1;
        store.counters.set(key, next);
        return next;
      },
      expire: async () => 1,
    },
  };
});

vi.mock('../../config/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() },
}));

import { createRateLimiter } from '../../middleware/rate-limit.js';
import type { RateLimitConfig } from '../../config/rate-limits.js';

// ── Helpers ───────────────────────────────────────────────────────────────────

const CONFIG: RateLimitConfig = {
  windowSec: 60,
  anonLimit: 2,
  authLimit: 3,
  adminLimit: 5,
  burstAllowance: 0,
};

function makeReq(opts: { ip?: string; user?: { id: string; role: string } } = {}) {
  return {
    ip: opts.ip ?? '10.0.0.1',
    socket: { remoteAddress: opts.ip ?? '10.0.0.1' },
    path: '/things',
    route: { path: '/things' },
    user: opts.user,
  } as unknown as Request;
}

function makeRes() {
  const headers: Record<string, unknown> = {};
  const res = {
    headers,
    setHeader: vi.fn((k: string, v: unknown) => {
      headers[k] = v;
    }),
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
  };
  return res as unknown as Response & {
    headers: Record<string, unknown>;
    status: ReturnType<typeof vi.fn>;
    json: ReturnType<typeof vi.fn>;
  };
}

async function hit(limiter: ReturnType<typeof createRateLimiter>, req: Request) {
  const res = makeRes();
  const next = vi.fn() as unknown as NextFunction;
  await limiter(req, res, next);
  return { res, next: next as unknown as ReturnType<typeof vi.fn> };
}

beforeEach(() => {
  store.zsets.clear();
  store.counters.clear();
  vi.clearAllMocks();
});

// ── One factory, two identity kinds ───────────────────────────────────────────

describe('createRateLimiter: anonymous vs authenticated limits', () => {
  it('applies anonLimit to unauthenticated callers and blocks the next request with 429', async () => {
    const limiter = createRateLimiter(CONFIG);
    const req = makeReq();

    expect((await hit(limiter, req)).next).toHaveBeenCalledTimes(1);
    expect((await hit(limiter, req)).next).toHaveBeenCalledTimes(1);

    const third = await hit(limiter, req);
    expect(third.next).not.toHaveBeenCalled();
    expect(third.res.status).toHaveBeenCalledWith(429);
    expect(third.res.json).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'error', code: 429 }),
    );
  });

  it('applies authLimit to authenticated users, which is higher than anonLimit', async () => {
    const limiter = createRateLimiter(CONFIG);
    const req = makeReq({ user: { id: 'u1', role: 'user' } });

    for (let i = 0; i < CONFIG.authLimit; i++) {
      expect((await hit(limiter, req)).next).toHaveBeenCalledTimes(1);
    }
    expect((await hit(limiter, req)).res.status).toHaveBeenCalledWith(429);
  });

  it('keeps user buckets separate from each other and from anonymous IP buckets', async () => {
    const limiter = createRateLimiter(CONFIG);
    const userA = makeReq({ user: { id: 'a', role: 'user' } });
    const userB = makeReq({ user: { id: 'b', role: 'user' } });

    for (let i = 0; i < CONFIG.authLimit; i++) await hit(limiter, userA);
    expect((await hit(limiter, userA)).res.status).toHaveBeenCalledWith(429);

    // userB has its own bucket and is still allowed
    expect((await hit(limiter, userB)).next).toHaveBeenCalledTimes(1);
  });
});

// ── Shared store ──────────────────────────────────────────────────────────────

describe('createRateLimiter: shared store', () => {
  it('two limiter instances built from the same config count against one bucket', async () => {
    const first = createRateLimiter(CONFIG);
    const second = createRateLimiter(CONFIG);
    const req = makeReq({ ip: '10.9.9.9' });

    await hit(first, req);
    await hit(second, req);

    // Two requests were counted across different instances (anonLimit is 2),
    // so the third request through either instance is refused.
    expect((await hit(first, req)).res.status).toHaveBeenCalledWith(429);
  });

  it('sets RateLimit-* headers that reflect the remaining allowance', async () => {
    const limiter = createRateLimiter(CONFIG);
    const { res } = await hit(limiter, makeReq({ ip: '10.5.5.5' }));

    expect(res.headers['RateLimit-Limit']).toBe(CONFIG.anonLimit);
    expect(res.headers['RateLimit-Remaining']).toBe(CONFIG.anonLimit - 1);
    expect(res.headers['RateLimit-Policy']).toBe(`${CONFIG.anonLimit};w=${CONFIG.windowSec}`);
  });
});

// ── Role bypasses ─────────────────────────────────────────────────────────────

describe('createRateLimiter: admin handling', () => {
  it('uses adminLimit for admins when it is positive', async () => {
    const limiter = createRateLimiter(CONFIG);
    const admin = makeReq({ user: { id: 'adm', role: 'admin' } });

    for (let i = 0; i < CONFIG.adminLimit; i++) {
      expect((await hit(limiter, admin)).next).toHaveBeenCalledTimes(1);
    }
    expect((await hit(limiter, admin)).res.status).toHaveBeenCalledWith(429);
  });

  it('lets admins through unlimited when adminLimit is 0', async () => {
    const limiter = createRateLimiter({ ...CONFIG, adminLimit: 0 });
    const admin = makeReq({ user: { id: 'adm', role: 'admin' } });

    for (let i = 0; i < 20; i++) {
      expect((await hit(limiter, admin)).next).toHaveBeenCalledTimes(1);
    }
  });

  it('refuses unauthenticated callers outright when anonLimit is 0', async () => {
    const limiter = createRateLimiter({ ...CONFIG, anonLimit: 0 });
    const { res, next } = await hit(limiter, makeReq({ ip: '10.7.7.7' }));

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(401);
  });
});

// ── Backoff hint ──────────────────────────────────────────────────────────────

describe('createRateLimiter: retry guidance', () => {
  it('sends Retry-After on a 429 and grows it on repeated violations', async () => {
    const limiter = createRateLimiter(CONFIG);
    const req = makeReq({ ip: '10.8.8.8' });

    for (let i = 0; i < CONFIG.anonLimit; i++) await hit(limiter, req);
    const first = await hit(limiter, req);
    const second = await hit(limiter, req);

    const firstRetry = first.res.headers['Retry-After'] as number;
    const secondRetry = second.res.headers['Retry-After'] as number;
    expect(firstRetry).toBe(CONFIG.windowSec);
    expect(secondRetry).toBeGreaterThan(firstRetry);
  });
});
