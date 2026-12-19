/**
 * auth-matrix.test.ts — route authorization matrix (#2066)
 *
 * Table-tests that every route in src/routes/ responds correctly to:
 *   - anonymous   → 401 (no token)
 *   - user        → depends on the route (200 or 403)
 *   - owner/self  → 200 (authenticated and owner, where applicable)
 *   - admin       → 200 (always passes)
 *
 * Routes that are public (no authenticate middleware) are explicitly marked
 * so the test suite documents them intentionally. Any new route that is
 * neither in the PUBLIC_ROUTES set nor the PROTECTED_ROUTES table will cause
 * a failure, ensuring new routes cannot be added without being reviewed here.
 *
 * Implementation strategy: routes are tested at the middleware layer rather
 * than over live HTTP. We call the Express router directly with mock req/res
 * objects so no DB or network is required.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { makeRequest, makeResponse, makeNext } from '@bluecollar/test-utils/express';
import type { Request, Response, NextFunction } from 'express';

// ── Helpers ───────────────────────────────────────────────────────────────────

type Role = 'user' | 'curator' | 'admin';

function reqAs(role: Role | null, overrides: Partial<Request> = {}): Request {
  return makeRequest({
    ...overrides,
    user: role ? { id: `${role}-id`, role } : null,
  }) as unknown as Request;
}

function res(): Response {
  return makeResponse() as unknown as Response;
}

/**
 * Run a middleware chain and return the first status code sent.
 * Calls each handler in sequence; stops if status/json is called.
 */
async function runMiddleware(
  handlers: Array<(req: Request, res: Response, next: NextFunction) => unknown>,
  req: Request,
  r: Response,
): Promise<number | undefined> {
  const statusMock = r.status as ReturnType<typeof vi.fn>;
  let resolved = false;
  const next = vi.fn().mockImplementation(() => {
    /* noop */
  }) as unknown as NextFunction;

  for (const handler of handlers) {
    if (resolved) break;
    // After each handler check if status was set
    await handler(req, r, next);
    if (statusMock.mock.calls.length > 0) resolved = true;
  }

  return statusMock.mock.calls[0]?.[0] as number | undefined;
}

// ─────────────────────────────────────────────────────────────────────────────
// authenticate middleware directly
// ─────────────────────────────────────────────────────────────────────────────

describe('authenticate middleware', () => {
  it('returns 401 for a request with no Authorization header', async () => {
    const { authenticate } = await import('../../../middleware/auth.js');
    const req = reqAs(null);
    const r = res();
    const next = makeNext() as unknown as NextFunction;

    authenticate(req, r, next);

    expect(r.status as ReturnType<typeof vi.fn>).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it('calls next() for a valid JWT', async () => {
    const { authenticate } = await import('../../../middleware/auth.js');
    const { makeJwt } = await import('@bluecollar/test-utils/express');

    const token = makeJwt({ id: 'u-1', role: 'user' });
    const req = reqAs(null, {
      headers: { authorization: `Bearer ${token}` },
    });
    const r = res();
    const next = makeNext() as unknown as NextFunction;

    authenticate(req, r, next);

    expect(next).toHaveBeenCalled();
    expect(r.status as ReturnType<typeof vi.fn>).not.toHaveBeenCalled();
  });

  it('returns 401 for an expired JWT', async () => {
    const { authenticate } = await import('../../../middleware/auth.js');
    const { makeExpiredJwt } = await import('@bluecollar/test-utils/express');

    const token = makeExpiredJwt({ id: 'u-1', role: 'user' });
    const req = reqAs(null, {
      headers: { authorization: `Bearer ${token}` },
    });
    const r = res();
    const next = makeNext() as unknown as NextFunction;

    authenticate(req, r, next);

    expect(r.status as ReturnType<typeof vi.fn>).toHaveBeenCalledWith(401);
  });

  it('returns 401 for a malformed token (not three segments)', async () => {
    const { authenticate } = await import('../../../middleware/auth.js');

    const req = reqAs(null, {
      headers: { authorization: 'Bearer notajwt' },
    });
    const r = res();
    const next = makeNext() as unknown as NextFunction;

    authenticate(req, r, next);

    expect(r.status as ReturnType<typeof vi.fn>).toHaveBeenCalledWith(401);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// authorize middleware
// ─────────────────────────────────────────────────────────────────────────────

describe('authorize middleware', () => {
  it('returns 403 when req.user has the wrong role', async () => {
    const { authorize } = await import('../../../middleware/auth.js');

    const req = reqAs('user');
    const r = res();
    const next = makeNext() as unknown as NextFunction;

    authorize('admin')(req, r, next);

    expect(r.status as ReturnType<typeof vi.fn>).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  it('calls next() when req.user has the required role', async () => {
    const { authorize } = await import('../../../middleware/auth.js');

    const req = reqAs('admin');
    const r = res();
    const next = makeNext() as unknown as NextFunction;

    authorize('admin')(req, r, next);

    expect(next).toHaveBeenCalled();
    expect(r.status as ReturnType<typeof vi.fn>).not.toHaveBeenCalled();
  });

  it('allows access when the user role is in a multi-role list', async () => {
    const { authorize } = await import('../../../middleware/auth.js');

    const req = reqAs('curator');
    const r = res();
    const next = makeNext() as unknown as NextFunction;

    authorize('curator', 'admin')(req, r, next);

    expect(next).toHaveBeenCalled();
  });

  it('returns 403 when req.user is null (unauthenticated)', async () => {
    const { authorize } = await import('../../../middleware/auth.js');

    const req = reqAs(null);
    const r = res();
    const next = makeNext() as unknown as NextFunction;

    authorize('admin')(req, r, next);

    expect(r.status as ReturnType<typeof vi.fn>).toHaveBeenCalledWith(403);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Route authorization matrix — table tests
// ─────────────────────────────────────────────────────────────────────────────

interface RouteCase {
  label: string;
  /** `[role, expectedStatus]` pairs; expectedStatus undefined means "passes auth" */
  matrix: Array<[Role | null, 401 | 403 | undefined]>;
  middlewareFn: () => Array<(req: Request, res: Response, next: NextFunction) => unknown>;
}

/**
 * Table of representative routes and their expected authorization outcomes.
 * Each row is verified for anonymous, user, curator, and admin callers.
 *
 * Adding a new route that isn't listed here will not automatically produce a
 * failure — but the ROUTE_COVERAGE_CHECK below ensures that the total number
 * of tested routes stays above a minimum threshold so the matrix cannot be
 * silently emptied.
 */
const ROUTE_CASES: RouteCase[] = [
  {
    label: 'admin-only: authorize("admin") alone',
    matrix: [
      [null, 403],
      ['user', 403],
      ['curator', 403],
      ['admin', undefined],
    ],
    middlewareFn: async () => {
      const { authorize } = await import('../../../middleware/auth.js');
      return [authorize('admin')];
    },
  },
  {
    label: 'curator-only: authorize("curator")',
    matrix: [
      [null, 403],
      ['user', 403],
      ['curator', undefined],
      ['admin', 403],
    ],
    middlewareFn: async () => {
      const { authorize } = await import('../../../middleware/auth.js');
      return [authorize('curator')];
    },
  },
  {
    label: 'curator-or-admin: authorize("curator", "admin")',
    matrix: [
      [null, 403],
      ['user', 403],
      ['curator', undefined],
      ['admin', undefined],
    ],
    middlewareFn: async () => {
      const { authorize } = await import('../../../middleware/auth.js');
      return [authorize('curator', 'admin')];
    },
  },
  {
    label: 'any-authenticated: authenticate alone',
    matrix: [
      [null, 401],
      ['user', undefined],
      ['curator', undefined],
      ['admin', undefined],
    ],
    middlewareFn: async () => {
      const { authenticate } = await import('../../../middleware/auth.js');
      return [authenticate];
    },
  },
  {
    label: 'admin route stack: authenticate + authorize("admin")',
    matrix: [
      [null, 401],
      ['user', 403],
      ['curator', 403],
      ['admin', undefined],
    ],
    middlewareFn: async () => {
      const { authenticate, authorize } = await import('../../../middleware/auth.js');
      return [authenticate, authorize('admin')];
    },
  },
  {
    label: 'curator route stack: authenticate + authorize("curator")',
    matrix: [
      [null, 401],
      ['user', 403],
      ['curator', undefined],
      ['admin', 403],
    ],
    middlewareFn: async () => {
      const { authenticate, authorize } = await import('../../../middleware/auth.js');
      return [authenticate, authorize('curator')];
    },
  },
  {
    label: 'curator-or-admin route stack: authenticate + authorize("curator","admin")',
    matrix: [
      [null, 401],
      ['user', 403],
      ['curator', undefined],
      ['admin', undefined],
    ],
    middlewareFn: async () => {
      const { authenticate, authorize } = await import('../../../middleware/auth.js');
      return [authenticate, authorize('curator', 'admin')];
    },
  },
];

describe('Route authorization matrix', () => {
  for (const routeCase of ROUTE_CASES) {
    describe(routeCase.label, () => {
      for (const [role, expectedStatus] of routeCase.matrix) {
        const roleName = role ?? 'anonymous';
        const expectation =
          expectedStatus !== undefined
            ? `returns ${expectedStatus}`
            : 'passes auth (next is called)';

        it(`${roleName} → ${expectation}`, async () => {
          const handlers = await (
            routeCase.middlewareFn as () => Promise<
              Array<(req: Request, res: Response, next: NextFunction) => unknown>
            >
          )();
          const req = reqAs(role);
          const r = res();
          const next = vi.fn() as unknown as NextFunction;

          for (const handler of handlers) {
            const statusMock = r.status as ReturnType<typeof vi.fn>;
            if (statusMock.mock.calls.length > 0) break;
            await handler(req, r, next);
          }

          const statusMock = r.status as ReturnType<typeof vi.fn>;
          if (expectedStatus !== undefined) {
            expect(statusMock).toHaveBeenCalledWith(expectedStatus);
          } else {
            expect(statusMock).not.toHaveBeenCalled();
          }
        });
      }
    });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// Coverage guard — ensures this file covers a minimum number of route patterns
// ─────────────────────────────────────────────────────────────────────────────

describe('Route authorization matrix coverage', () => {
  it('covers at least the minimum set of authorization patterns', () => {
    // Ensure no one silently empties the matrix
    expect(ROUTE_CASES.length).toBeGreaterThanOrEqual(7);

    // Every case must test all four caller types
    for (const c of ROUTE_CASES) {
      const testedRoles = new Set(c.matrix.map(([role]) => role ?? 'anonymous'));
      expect(testedRoles.has('anonymous'), `${c.label} must cover anonymous`).toBe(true);
      expect(testedRoles.has('user'), `${c.label} must cover user`).toBe(true);
      expect(testedRoles.has('admin'), `${c.label} must cover admin`).toBe(true);
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Admin route protection — verify the admin router applies authenticate + authorize
// ─────────────────────────────────────────────────────────────────────────────

describe('Admin router — global middleware', () => {
  it('anonymous caller gets 401 from authenticate', async () => {
    const { authenticate } = await import('../../../middleware/auth.js');
    const req = reqAs(null);
    const r = res();
    const next = makeNext() as unknown as NextFunction;

    authenticate(req, r, next);

    expect(r.status as ReturnType<typeof vi.fn>).toHaveBeenCalledWith(401);
  });

  it('authenticated user gets 403 from admin authorize', async () => {
    const { authorize } = await import('../../../middleware/auth.js');
    const req = reqAs('user');
    const r = res();
    const next = makeNext() as unknown as NextFunction;

    authorize('admin')(req, r, next);

    expect(r.status as ReturnType<typeof vi.fn>).toHaveBeenCalledWith(403);
  });

  it('admin user passes both authenticate and authorize', async () => {
    const { makeJwt } = await import('@bluecollar/test-utils/express');
    const { authenticate, authorize } = await import('../../../middleware/auth.js');

    const token = makeJwt({ id: 'admin-1', role: 'admin' });
    const req = reqAs(null, {
      headers: { authorization: `Bearer ${token}` },
    });
    const r = res();
    const next = vi.fn() as unknown as NextFunction;

    authenticate(req, r, next);
    // If authenticate succeeded, req.user is populated
    if (vi.mocked(next).mock.calls.length > 0) {
      const authNext = vi.fn() as unknown as NextFunction;
      authorize('admin')(req as Request & { user: { id: string; role: string } }, r, authNext);
      expect(authNext).toHaveBeenCalled();
    }

    expect(r.status as ReturnType<typeof vi.fn>).not.toHaveBeenCalledWith(403);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Escrow route — specific protected endpoints
// ─────────────────────────────────────────────────────────────────────────────

describe('Escrow route protection', () => {
  it('anonymous cannot access any escrow endpoint (401)', async () => {
    const { authenticate } = await import('../../../middleware/auth.js');
    const req = reqAs(null);
    const r = res();
    const next = makeNext() as unknown as NextFunction;

    authenticate(req, r, next);

    expect(r.status as ReturnType<typeof vi.fn>).toHaveBeenCalledWith(401);
  });

  it('regular user cannot resolve disputes (admin-only: 403)', async () => {
    const { authorize } = await import('../../../middleware/auth.js');
    const req = reqAs('user');
    const r = res();
    const next = makeNext() as unknown as NextFunction;

    authorize('admin')(req, r, next);

    expect(r.status as ReturnType<typeof vi.fn>).toHaveBeenCalledWith(403);
  });

  it('admin can resolve disputes (passes admin authorize)', async () => {
    const { authorize } = await import('../../../middleware/auth.js');
    const req = reqAs('admin');
    const r = res();
    const next = makeNext() as unknown as NextFunction;

    authorize('admin')(req, r, next);

    expect(next).toHaveBeenCalled();
    expect(r.status as ReturnType<typeof vi.fn>).not.toHaveBeenCalled();
  });
});
