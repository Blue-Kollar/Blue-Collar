/**
 * Frontend error mapping (issue #1987): typed error classes, status-to-error
 * mapping, and user-facing message mapping kept in separate, testable layers.
 */
import { describe, it, expect } from 'vitest';
import {
  ApiError,
  HttpError,
  NetworkError,
  ValidationError,
  errorFromResponse,
  normalizeError,
  parseApiError,
  isRetryable,
  formatErrorMessage,
} from '@/lib/errors';

describe('Error types (#1987)', () => {
  it('keeps the class hierarchy intact', () => {
    expect(new HttpError(500)).toBeInstanceOf(ApiError);
    expect(new NetworkError()).toBeInstanceOf(ApiError);
    expect(new ValidationError()).toBeInstanceOf(ApiError);
  });

  it('defaults HttpError retryability to true only for 5xx and 429', () => {
    expect(new HttpError(503).retryable).toBe(true);
    expect(new HttpError(429).retryable).toBe(true);
    expect(new HttpError(404).retryable).toBe(false);
  });
});

describe('Status-to-error mapping (#1987)', () => {
  it.each([
    [400, ValidationError, 'VALIDATION_ERROR'],
    [422, ValidationError, 'VALIDATION_ERROR'],
    [401, HttpError, 'UNAUTHORIZED'],
    [403, HttpError, 'UNAUTHORIZED'],
    [404, HttpError, 'NOT_FOUND'],
    [409, HttpError, 'CONFLICT'],
    [429, HttpError, 'RATE_LIMITED'],
  ])('maps status %i to %s with code %s', (status, Klass, code) => {
    const err = errorFromResponse(status);
    expect(err).toBeInstanceOf(Klass);
    expect(err.code).toBe(code);
  });

  it('keeps a caller-supplied message over the default', () => {
    expect(errorFromResponse(404, 'Worker missing').message).toBe('Worker missing');
  });
});

describe('Message mapping (#1987)', () => {
  it('maps a TypeError to a network message', () => {
    const parsed = parseApiError(new TypeError('Failed to fetch'));
    expect(parsed.code).toBe('NETWORK_ERROR');
    expect(parsed.retryable).toBe(true);
  });

  it('maps rate-limit text to a warning toast', () => {
    const parsed = parseApiError(new Error('429 Too Many Requests'));
    expect(parsed.code).toBe('RATE_LIMITED');
    expect(parsed.toastType).toBe('warning');
  });

  it('uses the fallback for unknown errors', () => {
    expect(parseApiError(new Error('zzz'), 'Custom fallback').message).toBe('Custom fallback');
  });

  it('returns a non-empty message for every known error code', () => {
    const samples = [
      new NetworkError(),
      new ValidationError(),
      errorFromResponse(401),
      errorFromResponse(404),
      errorFromResponse(409),
      errorFromResponse(429),
      errorFromResponse(500),
    ];
    samples.forEach((e) => expect(formatErrorMessage(e).length).toBeGreaterThan(0));
  });
});

describe('Normalisation helpers (#1987)', () => {
  it('returns ApiError instances unchanged', () => {
    const err = new HttpError(404);
    expect(normalizeError(err)).toBe(err);
  });

  it('wraps unknown thrown values as retryable ApiError', () => {
    const err = normalizeError('boom');
    expect(err).toBeInstanceOf(ApiError);
    expect(err.message).toBe('boom');
    expect(isRetryable(err)).toBe(true);
  });
});
