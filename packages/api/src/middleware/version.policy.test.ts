/**
 * Versioning policy invariants for the version middleware — issue #2024.
 *
 * The policy is: one `VERSION_CONFIG` object is the single source of truth.
 * These tests lock the policy so future middleware changes cannot drift from it
 * and so the HTTP contract (path / Accept-Version resolution) stays backwards compatible.
 */
import { describe, it, expect, vi } from 'vitest';
import type { Request, Response, NextFunction } from 'express';
import { VERSION_CONFIG, versionMiddleware } from './version.js';

function run(path: string, headers: Record<string, string> = {}) {
  const req = {
    path,
    headers,
    get: (name: string) => headers[name.toLowerCase()] ?? undefined,
  } as unknown as Request;
  const setHeader = vi.fn();
  const res = { setHeader } as unknown as Response;
  const next = vi.fn() as unknown as NextFunction;
  versionMiddleware(req, res, next);
  return { req, setHeader, next };
}

describe('versioning policy (single source of truth)', () => {
  it('current version is one of the supported versions', () => {
    expect((VERSION_CONFIG.supported as readonly string[]).includes(VERSION_CONFIG.current)).toBe(
      true,
    );
  });

  it('every deprecated version is still a supported version', () => {
    for (const v of VERSION_CONFIG.deprecated) {
      expect(VERSION_CONFIG.supported).toContain(v);
    }
  });

  it('every supported version has rate limit, auth policy and sunset entries', () => {
    for (const v of VERSION_CONFIG.supported) {
      expect(VERSION_CONFIG.rateLimitByVersion).toHaveProperty(v);
      expect(VERSION_CONFIG.authPolicies).toHaveProperty(v);
      expect(VERSION_CONFIG.sunset).toHaveProperty(v);
    }
  });

  it('no policy table references a version that is not supported', () => {
    const supported = new Set<string>(VERSION_CONFIG.supported);
    for (const table of [
      VERSION_CONFIG.rateLimitByVersion,
      VERSION_CONFIG.authPolicies,
      VERSION_CONFIG.sunset,
    ]) {
      for (const key of Object.keys(table)) {
        expect(supported.has(key)).toBe(true);
      }
    }
  });

  it('every supported version requires JWT authentication', () => {
    for (const v of VERSION_CONFIG.supported) {
      expect(
        VERSION_CONFIG.authPolicies[v as keyof typeof VERSION_CONFIG.authPolicies].requireJWT,
      ).toBe(true);
    }
  });
});

describe('versionMiddleware resolution rules', () => {
  it('URL path version takes precedence over Accept-Version header', () => {
    const { req } = run('/api/v1/users', { 'accept-version': 'v2' });
    expect(req.apiVersion).toBe('v1');
  });

  it('Accept-Version header is honoured when the path is unversioned', () => {
    const { req } = run('/api/workers', { 'accept-version': 'v1' });
    expect(req.apiVersion).toBe('v1');
  });

  it('an unsupported Accept-Version falls back to the current version', () => {
    const { req } = run('/api/workers', { 'accept-version': 'v99' });
    expect(req.apiVersion).toBe(VERSION_CONFIG.current);
  });

  it('an unsupported path version falls back to the current version', () => {
    const { req } = run('/api/v99/users');
    expect(req.apiVersion).toBe(VERSION_CONFIG.current);
  });

  it('a path that merely contains a version segment elsewhere is not treated as versioned', () => {
    const { req } = run('/health/v1/ping');
    expect(req.apiVersion).toBe(VERSION_CONFIG.current);
  });

  it('always advertises the resolved version in X-API-Version and calls next()', () => {
    const { req, setHeader, next } = run('/api/v2/jobs');
    expect(setHeader).toHaveBeenCalledWith('X-API-Version', req.apiVersion);
    expect(next).toHaveBeenCalledTimes(1);
  });
});
