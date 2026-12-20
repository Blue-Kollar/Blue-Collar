/**
 * Security headers and origin restriction on the shared middleware (#1827).
 */

import express from 'express';
import request from 'supertest';
import { describe, it, expect } from 'vitest';
import { config } from '@/config/config.js';
import { securityHeaders, strictCors } from './security';

function buildApp() {
  const app = express();
  app.use(securityHeaders);
  app.use(strictCors);
  app.get('/ping', (_req, res) => res.json({ ok: true }));
  return app;
}

describe('security headers (#1827)', () => {
  it('sets helmet defaults on responses', async () => {
    const res = await request(buildApp()).get('/ping');

    expect(res.status).toBe(200);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    expect(res.headers['strict-transport-security']).toContain('max-age=15552000');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('applies the restrictive content security policy', async () => {
    const res = await request(buildApp()).get('/ping');
    const csp = String(res.headers['content-security-policy']);

    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("script-src 'none'");
    expect(csp).toContain("object-src 'none'");
    // Helmet's HTML defaults (unsafe-inline styles, 'self' scripts) must stay off.
    expect(csp).not.toContain('unsafe-inline');
    expect(csp).not.toContain("script-src 'self'");
  });

  it('does not emit the deprecated X-XSS-Protection filter header', async () => {
    const res = await request(buildApp()).get('/ping');
    expect(res.headers['x-xss-protection']).toBeUndefined();
  });
});

describe('CORS policy (#2100)', () => {
  it('uses an explicit allowlist and method list for preflight', async () => {
    const origin = config.allowedOrigins[0] ?? 'http://localhost:3001';
    const res = await request(buildApp())
      .options('/ping')
      .set('Origin', origin)
      .set('Access-Control-Request-Method', 'POST');

    expect(res.headers['access-control-allow-origin']).toBe(origin);
    expect(res.headers['access-control-allow-methods']).not.toBe('*');
    expect(res.headers['access-control-allow-methods']).toContain('POST');
    expect(res.headers['access-control-allow-credentials']).toBe('true');
    expect(res.headers['vary']).toContain('Origin');
  });
});
