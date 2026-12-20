/**
 * Tests for the structured request logger — issue #2028
 *
 * Verifies:
 *  - childLogger binds the request ID and user ID to every line it emits
 *  - childLogger falls back to null user ID for anonymous requests
 *  - requestLogger is a mountable Express middleware
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

import { logger } from '@/config/logger.js';
import { childLogger, requestLogger } from './request-logger.js';

describe('childLogger', () => {
  let childSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    childSpy = vi.spyOn(logger, 'child').mockReturnValue(logger);
  });

  it('binds requestId, userId and service to the child logger', () => {
    const req = { id: 'req-123', user: { id: 'user-9' } } as any;
    childLogger(req);
    expect(childSpy).toHaveBeenCalledWith({
      requestId: 'req-123',
      userId: 'user-9',
      service: 'bluecollar-api',
    });
  });

  it('uses null userId for anonymous requests', () => {
    childLogger({ id: 'req-anon' } as any);
    expect(childSpy).toHaveBeenCalledWith({
      requestId: 'req-anon',
      userId: null,
      service: 'bluecollar-api',
    });
  });
});

describe('requestLogger', () => {
  it('is an Express-compatible middleware function', () => {
    expect(typeof requestLogger).toBe('function');
    expect(requestLogger.length).toBeGreaterThanOrEqual(2);
  });
});
