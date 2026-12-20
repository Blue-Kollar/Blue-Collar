import cors from 'cors';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { corsConfig } from '@/config/cors.js';
import { MAX_DEPTH, exceedsMaxDepth } from '@/middleware/sanitize.js';
import type { NextFunction, Request, Response } from 'express';

export const MAX_BODY_SIZE = '100kb';
export const MAX_URLENCODED_SIZE = '100kb';
/** Re-exported from the sanitize middleware so a single depth cap is enforced. */
export const MAX_JSON_DEPTH = MAX_DEPTH;

export const securityHeaders = helmet({
  contentSecurityPolicy: {
    // The API only returns JSON. Disable Helmet's HTML-oriented defaults
    // (which allow 'self' scripts/styles) so the policy fails closed for every
    // directive that is not listed explicitly.
    useDefaults: false,
    directives: {
      defaultSrc: ["'none'"],
      baseUri: ["'none'"],
      formAction: ["'none'"],
      frameAncestors: ["'none'"],
      scriptSrc: ["'none'"],
      objectSrc: ["'none'"],
      // API responses are never rendered as documents; force HTTPS for any
      // browser that still tries to load one.
      upgradeInsecureRequests: [],
    },
  },
  hsts: {
    maxAge: 15_552_000,
    includeSubDomains: true,
    preload: true,
  },
  frameguard: { action: 'deny' },
  noSniff: true,
  dnsPrefetchControl: { allow: false },
  referrerPolicy: { policy: 'no-referrer' },
  // Exception: the legacy X-XSS-Protection filter is deprecated and can itself
  // introduce XSS. Keep it disabled; Helmet emits no X-XSS-Protection header.
  xssFilter: false,
  hidePoweredBy: true,
  ieNoOpen: true,
});

export const strictCors = cors(corsConfig);

/**
 * Global rate limiter — defence-in-depth against DoS and brute-force.
 * Applies to all routes after security headers/CORS but before any
 * application middleware. Route-specific limiters (auth, export) apply
 * on top of this one.
 *
 * Rate: 200 requests per minute per IP.
 */
export const globalRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
  message: { status: 'error', message: 'Too many requests, please try again later.', code: 429 },
});

export function depthLimiter(req: Request, _res: Response, next: NextFunction) {
  // Reuses the depth check from the sanitize middleware instead of walking the
  // body a second time with duplicated logic. Over-deep bodies are dropped.
  if (req.body && typeof req.body === 'object' && exceedsMaxDepth(req.body)) {
    req.body = {};
  }
  next();
}

export function applySecurity(app: { use: (mw: unknown) => void; disable: (x: string) => void }) {
  app.disable('x-powered-by');
  app.use(securityHeaders);
  app.use(strictCors);
  app.use(globalRateLimiter);
}
