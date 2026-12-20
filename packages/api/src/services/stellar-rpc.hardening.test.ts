import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppError, ErrorCode } from '@/utils/app-error.js';
import { StellarRpcClient } from './stellar-rpc.client.js';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Stellar RPC failure contract', () => {
  const client = new StellarRpcClient('https://horizon.example', 'https://friendbot.example');

  it('bounds account requests with a ten-second abort signal', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ balances: [], sequence: '1' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await client.getAccountInfo('GACCOUNT');

    expect(timeout).toHaveBeenCalledWith(10_000);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://horizon.example/accounts/GACCOUNT',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it('returns a typed service-unavailable error when a request times out', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new DOMException('timed out', 'TimeoutError')),
    );

    await expect(client.getAccountInfo('GACCOUNT')).rejects.toMatchObject({
      errorCode: ErrorCode.SERVICE_UNAVAILABLE,
      statusCode: 503,
    });
  });

  it('stops retrying a persistent upstream failure after three bounded attempts', async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const fetchMock = vi
      .fn()
      .mockResolvedValue({ ok: false, status: 503, statusText: 'Unavailable' });
    vi.stubGlobal('fetch', fetchMock);

    const failure = client.getAccountInfo('GACCOUNT').catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(3_000);
    const error = await failure;

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ errorCode: ErrorCode.SERVICE_UNAVAILABLE, statusCode: 503 });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
