import crypto from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WebhookService } from './webhook.service.js';
import type { PrismaClient } from '@prisma/client';

const subscriptionCreate = vi.fn();
const logCreate = vi.fn();
const logUpdate = vi.fn();
const subscriptions = vi.fn();
const db = {
  webhookSubscription: { create: subscriptionCreate, findMany: subscriptions },
  webhookLog: { create: logCreate, update: logUpdate },
} as unknown as PrismaClient;

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('webhook delivery security', () => {
  it.each([
    'http://127.0.0.1:8080/hook',
    'http://10.0.0.2/hook',
    'http://172.16.0.1/hook',
    'http://192.168.1.10/hook',
    'http://169.254.169.254/latest/meta-data',
    'http://[::1]/hook',
  ])('rejects private destination %s before persisting it', async (url) => {
    const service = new WebhookService({ db });

    await expect(service.createSubscription('user-1', url, ['payment.created'])).rejects.toThrow();
    expect(subscriptionCreate).not.toHaveBeenCalled();
  });

  it('signs the exact delivered timestamp and body and stops after three failed attempts', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 503 });
    vi.stubGlobal('fetch', fetchMock);
    subscriptions.mockResolvedValue([
      {
        id: 'sub-1',
        url: 'https://example.com/hook',
        secret: 'secret',
        isActive: true,
      },
    ]);
    logCreate.mockResolvedValue({ id: 'log-1' });
    logUpdate.mockResolvedValue({});

    await new WebhookService({ db }).publishEvent('payment.created', { amount: 10 });
    await vi.advanceTimersByTimeAsync(200_000);

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(logUpdate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ attempts: 3, success: false, statusCode: 503 }),
      }),
    );
    for (const [, request] of fetchMock.mock.calls) {
      const headers = request.headers as Record<string, string>;
      const expected = crypto
        .createHmac('sha256', 'secret')
        .update(`${headers['X-BlueCollar-Timestamp']}.${request.body}`)
        .digest('hex');
      expect(headers['X-BlueCollar-Signature']).toBe(`sha256=${expected}`);
      expect(headers['X-BlueCollar-Delivery']).toBe('log-1');
    }
    await vi.advanceTimersByTimeAsync(200_000);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
