/**
 * sdk.index-exports.test.ts — accuracy review of the public entry point
 * `src/index.ts` (issue #1980).
 *
 * The TSDoc on `index.ts` and `createSdk` makes concrete claims: which names
 * are exported, that `registry` is `null` without a contract id, that
 * `horizonUrl` is resolved from the network, and that the documented method
 * calls exist on the returned clients. These tests pin those claims to the
 * current code so the documentation cannot silently drift.
 *
 * Network access is blocked by the package setup file; nothing here calls out.
 */
import { describe, it, expect } from 'vitest';
import * as sdk from '../index.js';
import {
  createSdk,
  HorizonClient,
  RegistryClient,
  SdkError,
  STROOPS_PER_XLM,
  MAX_DECIMAL_PLACES,
  formatWalletAddress,
  formatXLM,
  isValidStellarAddress,
  createCacheKey,
  isCacheEntryExpired,
  DEFAULT_CACHE_TTL_MS,
} from '../index.js';

const CONTRACT_ID = 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC';

describe('public exports documented in index.ts', () => {
  it('exports the two documented clients and SdkError', () => {
    expect(typeof HorizonClient).toBe('function');
    expect(typeof RegistryClient).toBe('function');
    expect(typeof SdkError).toBe('function');
    expect(new SdkError('x')).toBeInstanceOf(Error);
  });

  it('exports createSdk as the single factory', () => {
    expect(typeof sdk.createSdk).toBe('function');
  });

  it('exports the shared Stellar constants and utilities', () => {
    expect(Number(STROOPS_PER_XLM)).toBe(10_000_000);
    expect(MAX_DECIMAL_PLACES).toBe(7);
    expect(typeof formatWalletAddress).toBe('function');
    expect(typeof formatXLM).toBe('function');
    expect(typeof isValidStellarAddress).toBe('function');
  });

  it('exports the cache helpers listed in the index with a 5-minute default TTL', () => {
    expect(typeof createCacheKey).toBe('function');
    expect(typeof isCacheEntryExpired).toBe('function');
    expect(DEFAULT_CACHE_TTL_MS).toBe(5 * 60 * 1000);
  });
});

describe('createSdk as documented', () => {
  it('builds a testnet HorizonClient with no registry when no contract id is given', () => {
    const instance = createSdk({ network: 'testnet' });

    expect(instance.horizon).toBeInstanceOf(HorizonClient);
    expect(instance.registry).toBeNull();
    expect(instance.config.horizonUrl).toBe('https://horizon-testnet.stellar.org');
  });

  it('documents that config includes the resolved horizonUrl', () => {
    const instance = createSdk({ network: 'mainnet' });
    expect(instance.config).toMatchObject({ network: 'mainnet' });
    expect(instance.config.horizonUrl).toMatch(/^https:\/\//);
  });

  it('uses an explicit horizonUrl over the network default', () => {
    const instance = createSdk({ network: 'testnet', horizonUrl: 'https://horizon.example.test' });
    expect(instance.config.horizonUrl).toBe('https://horizon.example.test');
  });

  it('builds a RegistryClient when registryContractId is supplied', () => {
    const instance = createSdk({ network: 'testnet', registryContractId: CONTRACT_ID });
    expect(instance.registry).toBeInstanceOf(RegistryClient);
  });

  it('exposes the documented method names on the returned clients', () => {
    const instance = createSdk({ network: 'testnet', registryContractId: CONTRACT_ID });

    expect(typeof instance.horizon.getAccountInfo).toBe('function');
    expect(typeof instance.registry?.simulateInvoke).toBe('function');
  });

  it('keeps the registry optional so the documented ?. call pattern is needed', () => {
    const instance = createSdk({ network: 'testnet' });
    // The docs say contract calls must be guarded: `sdk.registry?.simulateInvoke(...)`.
    expect(instance.registry?.simulateInvoke).toBeUndefined();
  });
});
