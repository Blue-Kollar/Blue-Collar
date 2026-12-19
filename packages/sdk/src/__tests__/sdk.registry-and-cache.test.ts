/**
 * packages/sdk — Deterministic tests for RegistryClient errors and cache expiry (issue #2076).
 *
 * All network traffic is faked through the shared `fakeFetch` helper, and all
 * timing is controlled with fake timers, so these tests never sleep and never
 * touch the live network.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { SOROBAN_RPC_URLS } from '../constants.js';
import { SdkError } from '../horizon.client.js';
import { RegistryClient } from '../registry.client.js';
import {
  createCacheKey,
  isCacheEntryExpired,
  DEFAULT_CACHE_TTL_MS,
  type CacheEntry,
} from '../utils/cache.js';
import { fakeFetch, jsonResponse, bodyOf } from './helpers/fake-transport.js';

const REGISTRY_ID = 'CREGISTRYTEST000000000000000000000000000000000000000000';

function makeRegistry(network: 'testnet' | 'mainnet' = 'testnet') {
  return new RegistryClient({ registryContractId: REGISTRY_ID, network });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

// ─────────────────────────────────────────────────────────────────────────────
// RegistryClient — success and request shape
// ─────────────────────────────────────────────────────────────────────────────

describe('RegistryClient.simulateInvoke — success path', () => {
  it('returns the `result` field of a successful simulateTransaction response', async () => {
    fakeFetch(() => jsonResponse({ jsonrpc: '2.0', id: 1, result: { entry: 'ok' } }));
    await expect(makeRegistry().simulateInvoke('get_entry')).resolves.toEqual({ entry: 'ok' });
  });

  it('posts a simulateTransaction JSON-RPC call to the testnet RPC URL', async () => {
    const spy = fakeFetch(() => jsonResponse({ result: null }));
    await makeRegistry('testnet').simulateInvoke('get_entry', ['GABC']);

    expect(spy).toHaveBeenCalledTimes(1);
    const [url, init] = spy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(SOROBAN_RPC_URLS.testnet);
    expect(init.method).toBe('POST');
    const body = bodyOf(init) as { method: string; params: { transaction: string } };
    expect(body.method).toBe('simulateTransaction');
    expect(JSON.parse(body.params.transaction)).toEqual({
      contractId: REGISTRY_ID,
      method: 'get_entry',
    });
  });

  it('targets the mainnet RPC URL when configured for mainnet', async () => {
    const spy = fakeFetch(() => jsonResponse({ result: 1 }));
    await makeRegistry('mainnet').simulateInvoke('count');
    expect(spy.mock.calls[0]?.[0]).toBe(SOROBAN_RPC_URLS.mainnet);
  });

  it('defaults args to an empty list', async () => {
    fakeFetch(() => jsonResponse({ result: 'ok' }));
    await expect(makeRegistry().simulateInvoke('ping')).resolves.toBe('ok');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// RegistryClient — error paths
// ─────────────────────────────────────────────────────────────────────────────

describe('RegistryClient.simulateInvoke — error paths', () => {
  it('throws SdkError carrying the HTTP status when the RPC responds non-OK', async () => {
    fakeFetch(() => new Response('boom', { status: 503, statusText: 'Service Unavailable' }));

    const err = await makeRegistry()
      .simulateInvoke('get_entry')
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SdkError);
    expect((err as SdkError).statusCode).toBe(503);
    expect((err as SdkError).message).toBe('RPC error: Service Unavailable');
  });

  it('throws SdkError with status 404 for a non-OK 404 from the RPC', async () => {
    fakeFetch(() => new Response('', { status: 404, statusText: 'Not Found' }));

    const err = await makeRegistry()
      .simulateInvoke('get_entry')
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SdkError);
    expect((err as SdkError).statusCode).toBe(404);
  });

  it('throws SdkError with status 400 when the contract reports an error', async () => {
    fakeFetch(() =>
      jsonResponse({ jsonrpc: '2.0', id: 1, error: { message: 'worker not found' } }),
    );

    const err = await makeRegistry()
      .simulateInvoke('get_entry')
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SdkError);
    expect((err as SdkError).statusCode).toBe(400);
    expect((err as SdkError).message).toBe('Contract error: worker not found');
  });

  it('propagates a network-level rejection without wrapping it', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));

    await expect(makeRegistry().simulateInvoke('get_entry')).rejects.toThrow('fetch failed');
  });

  it('propagates an AbortError from a timed-out request', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new DOMException('The operation was aborted.', 'AbortError')),
    );

    const err = await makeRegistry()
      .simulateInvoke('get_entry')
      .catch((e: unknown) => e);
    expect((err as Error).name).toBe('AbortError');
  });

  it('surfaces malformed JSON from the RPC as a SyntaxError', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        statusText: 'OK',
        json: () => Promise.reject(new SyntaxError('Unexpected token < in JSON')),
      } as unknown as Response),
    );

    await expect(makeRegistry().simulateInvoke('get_entry')).rejects.toBeInstanceOf(SyntaxError);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Cache expiry — deterministic with fake timers, no sleeps
// ─────────────────────────────────────────────────────────────────────────────

describe('cache expiry — deterministic lifecycle', () => {
  it('a default-TTL entry is fresh just before five minutes and expired at five minutes', () => {
    vi.useFakeTimers();
    const cachedAt = 1_700_000_000_000;
    vi.setSystemTime(cachedAt);
    const entry: CacheEntry<string> = {
      data: 'categories',
      timestamp: cachedAt,
      ttl: DEFAULT_CACHE_TTL_MS,
    };

    vi.setSystemTime(cachedAt + DEFAULT_CACHE_TTL_MS - 1);
    expect(isCacheEntryExpired(entry)).toBe(false);

    vi.setSystemTime(cachedAt + DEFAULT_CACHE_TTL_MS);
    expect(isCacheEntryExpired(entry)).toBe(true);
  });

  it('a zero-TTL entry is expired immediately', () => {
    expect(isCacheEntryExpired({ timestamp: 500, ttl: 0 }, 500)).toBe(true);
  });

  it('an entry cached in the future relative to now is not expired', () => {
    expect(isCacheEntryExpired({ timestamp: 2_000, ttl: 100 }, 1_000)).toBe(false);
  });

  it('keys for different workers stay distinct while their entries age independently', () => {
    vi.useFakeTimers();
    vi.setSystemTime(10_000);
    const keyA = createCacheKey('cache', 'worker', 'GA');
    const keyB = createCacheKey('cache', 'worker', 'GB');
    const entryA: CacheEntry = { data: 'a', timestamp: 10_000, ttl: 1_000 };
    const entryB: CacheEntry = { data: 'b', timestamp: 10_500, ttl: 1_000 };

    vi.setSystemTime(11_000);
    expect(keyA).not.toBe(keyB);
    expect(isCacheEntryExpired(entryA)).toBe(true);
    expect(isCacheEntryExpired(entryB)).toBe(false);
  });
});
