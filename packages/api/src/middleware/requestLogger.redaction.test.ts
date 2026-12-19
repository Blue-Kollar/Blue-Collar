/**
 * Redaction tests for structured logging — issue #2028
 *
 * Verifies that tokens and PII never reach log output, using the same
 * REDACT_PATHS list the shared logger is configured with.
 */
import { describe, it, expect } from 'vitest';
import pino from 'pino';
import { Writable } from 'node:stream';
import { REDACT_PATHS } from '@/config/logger.js';

function capture() {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk, _enc, cb) {
      lines.push(chunk.toString());
      cb();
    },
  });
  const log = pino({ redact: { paths: REDACT_PATHS, censor: '[REDACTED]' } }, stream);
  return { log, lines };
}

describe('log redaction (#2028)', () => {
  it('redacts top-level and nested tokens and passwords', () => {
    const { log, lines } = capture();
    log.info(
      {
        token: 'secret-token',
        password: 'hunter2',
        user: { token: 'nested-token', password: 'p' },
      },
      'login',
    );
    const out = lines.join('');
    expect(out).not.toContain('secret-token');
    expect(out).not.toContain('hunter2');
    expect(out).not.toContain('nested-token');
    expect(out).toContain('[REDACTED]');
  });

  it('redacts email and phone PII', () => {
    const { log, lines } = capture();
    log.info(
      { email: 'a@example.com', phone: '+15555550100', contact: { email: 'b@example.com' } },
      'contact',
    );
    const out = lines.join('');
    expect(out).not.toContain('a@example.com');
    expect(out).not.toContain('+15555550100');
    expect(out).not.toContain('b@example.com');
  });

  it('redacts authorization and cookie headers on requests', () => {
    const { log, lines } = capture();
    log.info({ req: { headers: { authorization: 'Bearer abc', cookie: 'sid=xyz' } } }, 'req');
    const out = lines.join('');
    expect(out).not.toContain('Bearer abc');
    expect(out).not.toContain('sid=xyz');
  });

  it('keeps non-sensitive fields intact', () => {
    const { log, lines } = capture();
    log.info({ requestId: 'req-1', statusCode: 200 }, 'ok');
    const out = lines.join('');
    expect(out).toContain('req-1');
    expect(out).toContain('200');
  });
});
