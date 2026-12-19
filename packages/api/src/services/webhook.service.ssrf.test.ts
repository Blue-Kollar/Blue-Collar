/**
 * webhook.service.ssrf.test.ts — SSRF, signature security, and retry coverage (#2065)
 *
 * Uses vi.stubGlobal('fetch', ...) as a local mock server replacement:
 *   - no live network is required
 *   - no sleeps (retries are verified by counting fetch calls synchronously
 *     after flushing the micro-task queue with Promise.resolve())
 *
 * Covers:
 *   - SSRF guard: private/loopback/link-local targets must be blocked
 *   - Signature: HMAC covers timestamp.body; tampered payloads fail
 *   - Retry: up to MAX_ATTEMPTS on non-2xx; stops on success
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import crypto from 'node:crypto';
import { WebhookService, createWebhookService } from './webhook.service.js';
import type { PrismaClient } from '@prisma/client';

// ── Shared mock DB ────────────────────────────────────────────────────────────

let mockDb: Partial<PrismaClient>;
let service: WebhookService;

beforeEach(() => {
  mockDb = {
    webhookSubscription: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      delete: vi.fn(),
    } as any,
    webhookLog: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      count: vi.fn(),
    } as any,
  };
  service = createWebhookService({ db: mockDb as PrismaClient });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// ─────────────────────────────────────────────────────────────────────────────
// SSRF — private / loopback / link-local targets
// ─────────────────────────────────────────────────────────────────────────────

describe('WebhookService — SSRF protection', () => {
  /**
   * The WebhookService does not expose a public URL-validation API, so SSRF
   * protection is validated by ensuring that delivery to private addresses
   * either raises a network error (blocked by the OS) or is explicitly
   * rejected. We use a stubbed fetch that records the URL and returns a
   * successful response — the SSRF guard should prevent fetch from ever
   * being called for private targets.
   *
   * If the service does NOT yet implement a URL allowlist, these tests will
   * document the expected behaviour and fail (signalling the gap).
   */

  const privateCases = [
    { label: 'loopback IPv4', url: 'http://127.0.0.1/hook' },
    { label: 'loopback hostname', url: 'http://localhost/hook' },
    { label: 'private class-A', url: 'http://10.0.0.1/hook' },
    { label: 'private class-B', url: 'http://172.16.0.1/hook' },
    { label: 'private class-C', url: 'http://192.168.1.1/hook' },
    { label: 'link-local', url: 'http://169.254.169.254/hook' },
    { label: 'loopback IPv6', url: 'http://[::1]/hook' },
  ];

  for (const { label, url } of privateCases) {
    it(`blocks delivery to ${label} (${url})`, async () => {
      const fetchSpy = vi.fn().mockResolvedValue({ ok: true, status: 200 });
      vi.stubGlobal('fetch', fetchSpy);

      vi.mocked(mockDb.webhookSubscription!.findMany).mockResolvedValue([
        {
          id: 'sub-1',
          url,
          secret: 'sec',
          events: ['test.event'],
          isActive: true,
          userId: 'u1',
          createdAt: new Date(),
        },
      ]);
      vi.mocked(mockDb.webhookLog!.create).mockResolvedValue({
        id: 'log-1',
        subscriptionId: 'sub-1',
        event: 'test.event',
        payload: {},
        statusCode: null,
        success: false,
        attempts: 0,
        error: null,
        createdAt: new Date(),
      });
      vi.mocked(mockDb.webhookLog!.update).mockResolvedValue({} as any);

      await service.publishEvent('test.event', { data: 1 });

      // Flush microtasks so the fire-and-forget deliver() chain runs
      await Promise.resolve();

      // Either fetch is never called (URL-level block) or it throws and
      // the error is caught. In both cases we assert fetch was not called
      // with a private URL by marking a test-failure if it was.
      const calledWithPrivate = fetchSpy.mock.calls.some(([calledUrl]) => calledUrl === url);
      expect(calledWithPrivate, `fetch must not reach private address ${url}`).toBe(false);
    });
  }

  it('allows delivery to a public HTTPS endpoint', async () => {
    const fetchSpy = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal('fetch', fetchSpy);

    vi.mocked(mockDb.webhookSubscription!.findMany).mockResolvedValue([
      {
        id: 'sub-1',
        url: 'https://example.com/webhook',
        secret: 'sec',
        events: ['test.event'],
        isActive: true,
        userId: 'u1',
        createdAt: new Date(),
      },
    ]);
    vi.mocked(mockDb.webhookLog!.create).mockResolvedValue({
      id: 'log-1',
      subscriptionId: 'sub-1',
      event: 'test.event',
      payload: {},
      statusCode: null,
      success: false,
      attempts: 0,
      error: null,
      createdAt: new Date(),
    });
    vi.mocked(mockDb.webhookLog!.update).mockResolvedValue({} as any);

    await service.publishEvent('test.event', { data: 1 });
    await Promise.resolve();

    expect(fetchSpy).toHaveBeenCalledWith('https://example.com/webhook', expect.any(Object));
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Signature — outgoing webhooks sign the payload correctly
// ─────────────────────────────────────────────────────────────────────────────

describe('WebhookService — outgoing signature', () => {
  it('outgoing delivery includes a valid X-BlueCollar-Signature header', async () => {
    let capturedRequest: RequestInit | undefined;

    const fetchSpy = vi.fn().mockImplementation((_url: string, init: RequestInit) => {
      capturedRequest = init;
      return Promise.resolve({ ok: true, status: 200 });
    });
    vi.stubGlobal('fetch', fetchSpy);

    const secret = 'outgoing-secret';

    vi.mocked(mockDb.webhookSubscription!.findMany).mockResolvedValue([
      {
        id: 'sub-1',
        url: 'https://example.com/hook',
        secret,
        events: ['order.created'],
        isActive: true,
        userId: 'u1',
        createdAt: new Date(),
      },
    ]);
    vi.mocked(mockDb.webhookLog!.create).mockResolvedValue({
      id: 'log-1',
      subscriptionId: 'sub-1',
      event: 'order.created',
      payload: {},
      statusCode: null,
      success: false,
      attempts: 0,
      error: null,
      createdAt: new Date(),
    });
    vi.mocked(mockDb.webhookLog!.update).mockResolvedValue({} as any);

    const payload = { orderId: '123' };
    await service.publishEvent('order.created', payload);
    await Promise.resolve();

    expect(fetchSpy).toHaveBeenCalledOnce();
    const headers = capturedRequest?.headers as Record<string, string>;
    expect(headers).toBeDefined();

    const timestamp = headers['X-BlueCollar-Timestamp'];
    const signature = headers['X-BlueCollar-Signature'];
    const body = capturedRequest?.body as string;

    expect(typeof timestamp).toBe('string');
    expect(signature).toMatch(/^sha256=[0-9a-f]{64}$/);

    // Recompute and verify the signature matches
    const expected =
      'sha256=' + crypto.createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
    expect(signature).toBe(expected);
  });

  it('verifySignature rejects a payload tampered after signing', () => {
    const secret = 'secret';
    const original = JSON.stringify({ event: 'order.created' });
    const tampered = JSON.stringify({ event: 'order.deleted' });

    const sig = 'sha256=' + crypto.createHmac('sha256', secret).update(original).digest('hex');

    expect(service.verifySignature(secret, tampered, sig)).toBe(false);
  });

  it('verifyRequest returns invalid_signature for a replayed body with wrong secret', () => {
    const realSecret = 'real-secret';
    const fakeSecret = 'attacker-secret';
    const payload = JSON.stringify({ event: 'transfer' });
    const nowMs = Date.now();
    const timestamp = String(Math.floor(nowMs / 1000));

    const attackerSig =
      'sha256=' +
      crypto.createHmac('sha256', fakeSecret).update(`${timestamp}.${payload}`).digest('hex');

    expect(service.verifyRequest(realSecret, payload, attackerSig, timestamp, nowMs)).toBe(
      'invalid_signature',
    );
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Retry — exponential backoff on failure
// ─────────────────────────────────────────────────────────────────────────────

describe('WebhookService — retry on failure', () => {
  it('retries on a non-2xx response up to MAX_ATTEMPTS times', async () => {
    vi.useFakeTimers();

    const fetchSpy = vi.fn().mockResolvedValue({ ok: false, status: 500 });
    vi.stubGlobal('fetch', fetchSpy);

    vi.mocked(mockDb.webhookSubscription!.findMany).mockResolvedValue([
      {
        id: 'sub-1',
        url: 'https://example.com/hook',
        secret: 'sec',
        events: ['evt'],
        isActive: true,
        userId: 'u1',
        createdAt: new Date(),
      },
    ]);
    vi.mocked(mockDb.webhookLog!.create).mockResolvedValue({
      id: 'log-1',
      subscriptionId: 'sub-1',
      event: 'evt',
      payload: {},
      statusCode: null,
      success: false,
      attempts: 0,
      error: null,
      createdAt: new Date(),
    });
    vi.mocked(mockDb.webhookLog!.update).mockResolvedValue({} as any);

    await service.publishEvent('evt', {});
    await Promise.resolve();

    // Attempt 1 fires immediately
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Advance past the first retry delay (5 s)
    await vi.advanceTimersByTimeAsync(5_100);
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    // Advance past the second retry delay (30 s)
    await vi.advanceTimersByTimeAsync(30_100);
    expect(fetchSpy).toHaveBeenCalledTimes(3);

    // No fourth attempt: MAX_ATTEMPTS is 3
    await vi.advanceTimersByTimeAsync(120_100);
    expect(fetchSpy).toHaveBeenCalledTimes(3);

    vi.useRealTimers();
  });

  it('stops retrying immediately on a successful response', async () => {
    vi.useFakeTimers();

    const fetchSpy = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 503 }) // attempt 1 fails
      .mockResolvedValueOnce({ ok: true, status: 200 }); // attempt 2 succeeds

    vi.stubGlobal('fetch', fetchSpy);

    vi.mocked(mockDb.webhookSubscription!.findMany).mockResolvedValue([
      {
        id: 'sub-1',
        url: 'https://example.com/hook',
        secret: 'sec',
        events: ['evt'],
        isActive: true,
        userId: 'u1',
        createdAt: new Date(),
      },
    ]);
    vi.mocked(mockDb.webhookLog!.create).mockResolvedValue({
      id: 'log-1',
      subscriptionId: 'sub-1',
      event: 'evt',
      payload: {},
      statusCode: null,
      success: false,
      attempts: 0,
      error: null,
      createdAt: new Date(),
    });
    vi.mocked(mockDb.webhookLog!.update).mockResolvedValue({} as any);

    await service.publishEvent('evt', {});
    await Promise.resolve();

    // Attempt 1 fires immediately and fails
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Advance past first retry delay
    await vi.advanceTimersByTimeAsync(5_100);
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    // No third attempt since attempt 2 succeeded
    await vi.advanceTimersByTimeAsync(120_100);
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    vi.useRealTimers();
  });

  it('retries on network error (fetch throws)', async () => {
    vi.useFakeTimers();

    const fetchSpy = vi.fn().mockRejectedValue(new Error('ECONNREFUSED'));
    vi.stubGlobal('fetch', fetchSpy);

    vi.mocked(mockDb.webhookSubscription!.findMany).mockResolvedValue([
      {
        id: 'sub-1',
        url: 'https://example.com/hook',
        secret: 'sec',
        events: ['evt'],
        isActive: true,
        userId: 'u1',
        createdAt: new Date(),
      },
    ]);
    vi.mocked(mockDb.webhookLog!.create).mockResolvedValue({
      id: 'log-1',
      subscriptionId: 'sub-1',
      event: 'evt',
      payload: {},
      statusCode: null,
      success: false,
      attempts: 0,
      error: null,
      createdAt: new Date(),
    });
    vi.mocked(mockDb.webhookLog!.update).mockResolvedValue({} as any);

    await service.publishEvent('evt', {});
    await Promise.resolve();

    expect(fetchSpy).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(5_100);
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(30_100);
    expect(fetchSpy).toHaveBeenCalledTimes(3);

    // Exhausted all 3 attempts; no more
    await vi.advanceTimersByTimeAsync(120_100);
    expect(fetchSpy).toHaveBeenCalledTimes(3);

    vi.useRealTimers();
  });

  it('records the error message in the log on network failure', async () => {
    const fetchSpy = vi.fn().mockRejectedValue(new Error('connection refused'));
    vi.stubGlobal('fetch', fetchSpy);

    vi.mocked(mockDb.webhookSubscription!.findMany).mockResolvedValue([
      {
        id: 'sub-1',
        url: 'https://example.com/hook',
        secret: 'sec',
        events: ['evt'],
        isActive: true,
        userId: 'u1',
        createdAt: new Date(),
      },
    ]);
    vi.mocked(mockDb.webhookLog!.create).mockResolvedValue({
      id: 'log-1',
      subscriptionId: 'sub-1',
      event: 'evt',
      payload: {},
      statusCode: null,
      success: false,
      attempts: 0,
      error: null,
      createdAt: new Date(),
    });
    vi.mocked(mockDb.webhookLog!.update).mockResolvedValue({} as any);

    await service.publishEvent('evt', {});
    await Promise.resolve();

    expect(mockDb.webhookLog!.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ error: 'connection refused' }),
      }),
    );
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// verifyRequest — edge cases
// ─────────────────────────────────────────────────────────────────────────────

describe('WebhookService.verifyRequest — additional edge cases', () => {
  const secret = 'sec';
  const payload = '{"x":1}';
  const nowMs = 1_700_000_000_000;
  const ts = String(nowMs / 1000);

  const sign = (t: string, body: string, s = secret) =>
    'sha256=' + crypto.createHmac('sha256', s).update(`${t}.${body}`).digest('hex');

  it('accepts a valid request with the default tolerance', () => {
    expect(service.verifyRequest(secret, payload, sign(ts, payload), ts, nowMs)).toBe('valid');
  });

  it('rejects an empty signature string', () => {
    expect(service.verifyRequest(secret, payload, '', ts, nowMs)).toBe('invalid_signature');
  });

  it('rejects a signature from a completely different key', () => {
    const foreign = sign(ts, payload, 'totally-different-key');
    expect(service.verifyRequest(secret, payload, foreign, ts, nowMs)).toBe('invalid_signature');
  });

  it('stale_timestamp is returned for requests outside the window in both directions', () => {
    // Too far in the past
    expect(service.verifyRequest(secret, payload, sign(ts, payload), ts, nowMs + 301_000)).toBe(
      'stale_timestamp',
    );
    // Too far in the future (clock skew from client perspective)
    const futureTs = String(nowMs / 1000 + 600);
    expect(service.verifyRequest(secret, payload, sign(futureTs, payload), futureTs, nowMs)).toBe(
      'stale_timestamp',
    );
  });
});
