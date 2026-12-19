/**
 * Admin / owner authorization audit — issue #2026.
 *
 * Verifies:
 *  - every mutating admin route sits behind `authenticate` + `authorize('admin')`
 *    (checked statically against src/routes/admin.ts, so a new mutation cannot
 *    be mounted before the guard)
 *  - authorize('admin') rejects unauthenticated requests (403, next not called)
 *  - authorize('admin') rejects non-admin roles, including owner-like roles
 *  - authorize('admin') admits admins
 *  - authenticate rejects requests without a Bearer token (401)
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, vi } from 'vitest';
import { authorize, authenticate } from '@/middleware/auth.js';
import type { Request, Response, NextFunction } from 'express';

const here = path.dirname(fileURLToPath(import.meta.url));
const adminSource = readFileSync(path.resolve(here, 'admin.ts'), 'utf8');

function mockRes() {
  const res: any = {};
  res.status = vi.fn(() => res);
  res.json = vi.fn(() => res);
  return res as Response & { status: ReturnType<typeof vi.fn>; json: ReturnType<typeof vi.fn> };
}

function runAuthorize(user: unknown, ...roles: string[]) {
  const req = { user } as unknown as Request;
  const res = mockRes();
  const next = vi.fn() as unknown as NextFunction;
  authorize(...roles)(req, res, next);
  return { res, next };
}

describe('admin router guard ordering', () => {
  const guardIndex = adminSource.indexOf("router.use(authenticate, authorize('admin'))");

  it('applies authenticate and admin authorization router-wide', () => {
    expect(guardIndex).toBeGreaterThan(-1);
  });

  it('every mutating admin route is declared after the router-wide guard', () => {
    const mutations = [...adminSource.matchAll(/^router\.(post|put|patch|delete)\(/gm)];
    expect(mutations.length).toBeGreaterThan(0);
    for (const m of mutations) {
      expect(m.index!).toBeGreaterThan(guardIndex);
    }
  });

  it('no admin route is mounted without the guard in front of it', () => {
    const beforeGuard = adminSource.slice(0, guardIndex);
    expect(beforeGuard).not.toMatch(/^router\.(get|post|put|patch|delete)\(/m);
  });
});

describe('authorize("admin") negative cases', () => {
  it('rejects a request with no authenticated user (403, next not called)', () => {
    const { res, next } = runAuthorize(undefined, 'admin');
    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  it('rejects a worker/curator/user role', () => {
    for (const role of ['user', 'curator', 'worker']) {
      const { res, next } = runAuthorize({ id: 'u1', role }, 'admin');
      expect(res.status).toHaveBeenCalledWith(403);
      expect(next).not.toHaveBeenCalled();
    }
  });

  it('rejects a user whose role is only a substring/case variant of admin', () => {
    for (const role of ['ADMINISTRATOR', 'superadmin', 'Admin ']) {
      const { next } = runAuthorize({ id: 'u1', role }, 'admin');
      expect(next).not.toHaveBeenCalled();
    }
  });

  it('admits an admin', () => {
    const { res, next } = runAuthorize({ id: 'a1', role: 'admin' }, 'admin');
    expect(next).toHaveBeenCalledTimes(1);
    expect(res.status).not.toHaveBeenCalled();
  });
});

describe('authenticate negative cases', () => {
  it('rejects a request without a Bearer token with 401 and does not call next', () => {
    const req = { headers: {} } as unknown as Request;
    const res = mockRes();
    const next = vi.fn() as unknown as NextFunction;
    authenticate(req, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it('rejects a malformed token with 401 and does not call next', () => {
    const req = { headers: { authorization: 'Bearer not-a-jwt' } } as unknown as Request;
    const res = mockRes();
    const next = vi.fn() as unknown as NextFunction;
    authenticate(req, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });
});
