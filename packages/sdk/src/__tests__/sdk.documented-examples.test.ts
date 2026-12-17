/**
 * Verifies the public API documented in `packages/sdk/src/index.ts` (TSDoc)
 * matches the current code. Covers the examples and statements in the TSDoc
 * blocks for `createSdk`, `BlueCollarSdk`, and the re-exported clients.
 *
 * Tests only; no network access. `fetch` is never called because the
 * documented examples are exercised through construction and config resolution.
 */
import { describe, it, expect } from 'vitest';
import * as sdk from '../index.js';
import { createSdk, HorizonClient, RegistryClient, SdkError } from '../index.js';
import { HORIZON_URLS } from '../constants.js';

const CONTRACT_ID = 'CDOCUMENTEDEXAMPLEREGISTRY0000000000000000000000000000';

describe('documented public API – exports', () => {
  it('exposes the clients named in the package TSDoc', () => {
    expect(sdk.HorizonClient).toBeTypeOf('function');
    expect(sdk.RegistryClient).toBeTypeOf('function');
    expect(sdk.SdkError).toBeTypeOf('function');
  });

  it('exposes createSdk, the documented entry point', () => {
    expect(sdk.createSdk).toBeTypeOf('function');
  });

  it('re-exports the shared stellar utilities referenced by the docs', () => {
    expect(sdk.STROOPS_PER_XLM).toBeDefined();
    expect(sdk.MAX_DECIMAL_PLACES).toBeDefined();
    expect(sdk.formatXLM).toBeTypeOf('function');
    expect(sdk.formatWalletAddress).toBeTypeOf('function');
    expect(sdk.isValidStellarAddress).toBeTypeOf('function');
  });

  it('re-exports the cache helpers and default TTL', () => {
    expect(sdk.createCacheKey).toBeTypeOf('function');
    expect(sdk.isCacheEntryExpired).toBeTypeOf('function');
    expect(typeof sdk.DEFAULT_CACHE_TTL_MS).toBe('number');
  });
});

describe('documented public API – createSdk TSDoc examples', () => {
  it('example 1: read-only testnet usage yields a HorizonClient and no registry', () => {
    // Mirrors: const sdk = createSdk({ network: 'testnet' });
    const instance = createSdk({ network: 'testnet' });
    expect(instance.horizon).toBeInstanceOf(HorizonClient);
    expect(instance.registry).toBeNull();
  });

  it('example 2: registryContractId produces a RegistryClient', () => {
    // Mirrors: createSdk({ network: 'testnet', registryContractId: 'C...' })
    const instance = createSdk({ network: 'testnet', registryContractId: CONTRACT_ID });
    expect(instance.registry).toBeInstanceOf(RegistryClient);
  });

  it('remarks: registry is null when no registryContractId is supplied', () => {
    const instance = createSdk({ network: 'mainnet' });
    expect(instance.registry).toBeNull();
  });

  it('remarks: horizonUrl defaults to the URL for the chosen network', () => {
    expect(createSdk({ network: 'testnet' }).config.horizonUrl).toBe(HORIZON_URLS.testnet);
    expect(createSdk({ network: 'mainnet' }).config.horizonUrl).toBe(HORIZON_URLS.mainnet);
  });

  it('remarks: an explicit horizonUrl overrides the network default', () => {
    const custom = 'https://horizon.example.test';
    const instance = createSdk({ network: 'testnet', horizonUrl: custom });
    expect(instance.config.horizonUrl).toBe(custom);
  });

  it('returns the fully-resolved config including the network', () => {
    const instance = createSdk({ network: 'testnet' });
    expect(instance.config.network).toBe('testnet');
    expect(instance.config.horizonUrl).toBeTruthy();
  });
});

describe('documented public API – error type', () => {
  it('SdkError is an Error subclass', () => {
    const err = new SdkError('boom');
    expect(err).toBeInstanceOf(Error);
    expect(err.message).toBe('boom');
  });
});
