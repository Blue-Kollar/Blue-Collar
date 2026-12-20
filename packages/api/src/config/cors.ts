import { config } from './config.js';
import type { CorsOptions } from 'cors';

const allowedOrigins = config.allowedOrigins;

export const corsConfig: CorsOptions = {
  origin(origin, callback) {
    // Exception: requests without an Origin header (mobile apps, curl,
    // server-to-server) are not cross-origin browser requests, so CORS does
    // not protect them. Rejecting them would break non-browser clients.
    if (!origin) return callback(null, true);

    // Exception: local development without ALLOWED_ORIGINS. Never active in
    // production, where an empty allowlist rejects every browser origin.
    if (config.env !== 'production' && allowedOrigins.length === 0) {
      return callback(null, true);
    }

    if (allowedOrigins.includes(origin)) {
      return callback(null, true);
    }

    // Return 403 for unlisted origins. The serializer maps the `CORS:` prefix
    // to a 403 response envelope.
    const err = Object.assign(new Error('CORS: origin not allowed'), { status: 403 });
    callback(err);
  },
  // Credentials are only sent to origins explicitly present in the allowlist
  // above; no wildcard is ever used.
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: [
    'Accept',
    'Accept-Version',
    'Content-Type',
    'Authorization',
    'Idempotency-Key',
    'X-API-Version',
    'X-Request-ID',
  ],
  exposedHeaders: ['X-Request-ID', 'X-API-Version', 'Deprecation', 'Sunset', 'Link'],
  maxAge: 600,
  optionsSuccessStatus: 204,
};
