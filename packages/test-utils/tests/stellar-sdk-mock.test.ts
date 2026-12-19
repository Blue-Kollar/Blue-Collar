/**
 * Tests for packages/test-utils/src/stellar-sdk-mock.ts
 *
 * Issue #2058 — Stellar RPC and Horizon mocks: model success, failure, timeout
 *
 * Covers:
 *  - MockStellarServer: success, not_found, server_error, network_error, timeout
 *  - MockSorobanRpcServer: success, not_found, server_error, timeout
 *  - createMockStellarClient: wiring to MockStellarServer / overrides
 *  - mockAccountFixture, mockTransactionFixture
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  MockSorobanRpcServer,
  MockStellarServer,
  createMockStellarClient,
  mockAccountFixture,
  mockTransactionFixture,
} from '../src/stellar-sdk-mock';
import { MOCK_STELLAR_ADDRESS, MOCK_TX_HASH } from '../src/stellar-mocks';

// ─── mockAccountFixture ───────────────────────────────────────────────────────

describe('mockAccountFixture', () => {
  it('returns an account with the canonical MOCK_STELLAR_ADDRESS', () => {
    const fixture = mockAccountFixture();
    expect(fixture.id).toBe(MOCK_STELLAR_ADDRESS);
  });

  it('includes a native XLM balance', () => {
    const fixture = mockAccountFixture();
    expect(fixture.balances).toHaveLength(1);
    expect(fixture.balances[0].asset_type).toBe('native');
    expect(fixture.balances[0].balance).toBe('1000.0000000');
  });

  it('includes a signer matching the address', () => {
    const fixture = mockAccountFixture();
    expect(fixture.signers[0].key).toBe(MOCK_STELLAR_ADDRESS);
    expect(fixture.signers[0].weight).toBe(1);
  });
});

// ─── mockTransactionFixture ───────────────────────────────────────────────────

describe('mockTransactionFixture', () => {
  it('returns a transaction with the canonical MOCK_TX_HASH', () => {
    const fixture = mockTransactionFixture();
    expect(fixture.hash).toBe(MOCK_TX_HASH);
    expect(fixture.id).toBe(MOCK_TX_HASH);
  });

  it('marks the transaction as successful', () => {
    const fixture = mockTransactionFixture();
    expect(fixture.transaction_successful).toBe(true);
  });
});

// ─── MockStellarServer ────────────────────────────────────────────────────────

describe('MockStellarServer', () => {
  let server: MockStellarServer;

  beforeEach(() => {
    server = new MockStellarServer();
  });

  describe('success mode (default)', () => {
    it('getAccount returns default account fixture', async () => {
      const account = await server.getAccount(MOCK_STELLAR_ADDRESS);
      expect((account as any).id).toBe(MOCK_STELLAR_ADDRESS);
    });

    it('getAccount returns custom response when set', async () => {
      server.setAccountResponse(MOCK_STELLAR_ADDRESS, { id: 'custom', balance: '42' });
      const account = await server.getAccount(MOCK_STELLAR_ADDRESS);
      expect((account as any).id).toBe('custom');
    });

    it('submitTransaction returns a hash', async () => {
      const result = await server.submitTransaction('MOCK_XDR');
      expect(result.hash).toBe(MOCK_TX_HASH);
    });

    it('getTransaction returns fixture data', async () => {
      const tx = await server.getTransaction(MOCK_TX_HASH);
      expect((tx as any).hash).toBe(MOCK_TX_HASH);
    });

    it('getAccountTransactions returns a records array', async () => {
      const result = await server.getAccountTransactions(MOCK_STELLAR_ADDRESS);
      expect(result._embedded.records).toHaveLength(1);
    });
  });

  describe('not_found mode', () => {
    beforeEach(() => server.setFailureMode('not_found'));

    it('getAccount throws', async () => {
      await expect(server.getAccount(MOCK_STELLAR_ADDRESS)).rejects.toThrow('Account not found');
    });

    it('getTransaction throws', async () => {
      await expect(server.getTransaction(MOCK_TX_HASH)).rejects.toThrow('Transaction not found');
    });

    it('submitTransaction still succeeds', async () => {
      const result = await server.submitTransaction('XDR');
      expect(result.hash).toBe(MOCK_TX_HASH);
    });
  });

  describe('server_error mode', () => {
    beforeEach(() => server.setFailureMode('server_error'));

    it('getAccount throws', async () => {
      await expect(server.getAccount(MOCK_STELLAR_ADDRESS)).rejects.toThrow('Server error');
    });

    it('submitTransaction throws', async () => {
      await expect(server.submitTransaction('XDR')).rejects.toThrow('Server error');
    });

    it('getAccountTransactions throws', async () => {
      await expect(server.getAccountTransactions(MOCK_STELLAR_ADDRESS)).rejects.toThrow(
        'Server error',
      );
    });
  });

  describe('network_error mode', () => {
    beforeEach(() => server.setFailureMode('network_error'));

    it('getAccount throws', async () => {
      await expect(server.getAccount(MOCK_STELLAR_ADDRESS)).rejects.toThrow('Network error');
    });

    it('submitTransaction throws', async () => {
      await expect(server.submitTransaction('XDR')).rejects.toThrow('Network error');
    });
  });

  describe('timeout mode', () => {
    beforeEach(() => server.setFailureMode('timeout'));

    it('getAccount throws a timeout error', async () => {
      await expect(server.getAccount(MOCK_STELLAR_ADDRESS)).rejects.toThrow('Request timeout');
    });

    it('submitTransaction throws a timeout error', async () => {
      await expect(server.submitTransaction('XDR')).rejects.toThrow('Request timeout');
    });

    it('getTransaction throws a timeout error', async () => {
      await expect(server.getTransaction(MOCK_TX_HASH)).rejects.toThrow('Request timeout');
    });

    it('getAccountTransactions throws a timeout error', async () => {
      await expect(server.getAccountTransactions(MOCK_STELLAR_ADDRESS)).rejects.toThrow(
        'Request timeout',
      );
    });
  });

  describe('reset', () => {
    it('clears failure mode and custom responses', async () => {
      server.setFailureMode('server_error');
      server.setAccountResponse(MOCK_STELLAR_ADDRESS, { id: 'custom' });
      server.reset();
      // After reset, success mode and default fixture
      const account = await server.getAccount(MOCK_STELLAR_ADDRESS);
      expect((account as any).id).toBe(MOCK_STELLAR_ADDRESS);
    });
  });
});

// ─── MockSorobanRpcServer ─────────────────────────────────────────────────────

describe('MockSorobanRpcServer', () => {
  let server: MockSorobanRpcServer;

  beforeEach(() => {
    server = new MockSorobanRpcServer();
  });

  describe('success mode (default)', () => {
    it('simulateTransaction resolves with results', async () => {
      const result = await server.simulateTransaction('XDR');
      expect(result.results).toHaveLength(1);
      expect(result.latestLedger).toBe(12345);
    });

    it('sendTransaction resolves with PENDING status', async () => {
      const result = await server.sendTransaction('XDR');
      expect(result.status).toBe('PENDING');
      expect(result.latestLedger).toBe(12345);
    });

    it('getTransaction resolves with SUCCESS status', async () => {
      const result = await server.getTransaction('tx-id');
      expect(result.status).toBe('SUCCESS');
    });

    it('getAccount resolves with account data', async () => {
      const result = await server.getAccount(MOCK_STELLAR_ADDRESS);
      expect(result.accountId).toBe(MOCK_STELLAR_ADDRESS);
    });
  });

  describe('not_found mode', () => {
    beforeEach(() => server.setFailureMode('not_found'));

    it('getTransaction throws', async () => {
      await expect(server.getTransaction('tx-id')).rejects.toThrow('Transaction not found');
    });

    it('getAccount throws', async () => {
      await expect(server.getAccount(MOCK_STELLAR_ADDRESS)).rejects.toThrow('Account not found');
    });

    it('simulateTransaction still succeeds', async () => {
      const result = await server.simulateTransaction('XDR');
      expect(result.results).toHaveLength(1);
    });
  });

  describe('server_error mode', () => {
    beforeEach(() => server.setFailureMode('server_error'));

    it('simulateTransaction throws', async () => {
      await expect(server.simulateTransaction('XDR')).rejects.toThrow('Server error');
    });

    it('sendTransaction throws', async () => {
      await expect(server.sendTransaction('XDR')).rejects.toThrow('Server error');
    });
  });

  describe('timeout mode', () => {
    beforeEach(() => server.setFailureMode('timeout'));

    it('simulateTransaction throws a timeout error', async () => {
      await expect(server.simulateTransaction('XDR')).rejects.toThrow('Request timeout');
    });

    it('sendTransaction throws a timeout error', async () => {
      await expect(server.sendTransaction('XDR')).rejects.toThrow('Request timeout');
    });

    it('getTransaction throws a timeout error', async () => {
      await expect(server.getTransaction('tx-id')).rejects.toThrow('Request timeout');
    });

    it('getAccount throws a timeout error', async () => {
      await expect(server.getAccount(MOCK_STELLAR_ADDRESS)).rejects.toThrow('Request timeout');
    });
  });

  describe('reset', () => {
    it('clears failure mode back to success', async () => {
      server.setFailureMode('server_error');
      server.reset();
      const result = await server.simulateTransaction('XDR');
      expect(result.results).toHaveLength(1);
    });
  });
});

// ─── createMockStellarClient ──────────────────────────────────────────────────

describe('createMockStellarClient', () => {
  it('wires getAccountInfo through MockStellarServer.getAccount', async () => {
    const server = new MockStellarServer();
    const client = createMockStellarClient(server);
    expect(client.horizonServer).toBe(server);
    const account = await client.getAccountInfo(MOCK_STELLAR_ADDRESS);
    expect((account as any).id).toBe(MOCK_STELLAR_ADDRESS);
  });

  it('wires broadcastTransaction through MockStellarServer.submitTransaction', async () => {
    const server = new MockStellarServer();
    const client = createMockStellarClient(server);
    const result = await client.broadcastTransaction('XDR');
    expect(result.hash).toBe(MOCK_TX_HASH);
  });

  it('wires pollTransactionStatus through MockStellarServer.getTransaction', async () => {
    const server = new MockStellarServer();
    const client = createMockStellarClient(server);
    const result = await client.pollTransactionStatus(MOCK_TX_HASH);
    expect((result as any).hash).toBe(MOCK_TX_HASH);
  });

  it('propagates server timeout to getAccountInfo', async () => {
    const server = new MockStellarServer();
    server.setFailureMode('timeout');
    const client = createMockStellarClient(server);
    await expect(client.getAccountInfo(MOCK_STELLAR_ADDRESS)).rejects.toThrow('Request timeout');
  });

  it('accepts per-method override functions', async () => {
    const getAccountInfo = async () => ({ id: 'override' });
    const client = createMockStellarClient({ getAccountInfo });
    const account = await client.getAccountInfo(MOCK_STELLAR_ADDRESS);
    expect((account as any).id).toBe('override');
  });

  it('defaults to empty MockStellarServer when called with no arguments', async () => {
    const client = createMockStellarClient();
    const account = await client.getAccountInfo(MOCK_STELLAR_ADDRESS);
    expect((account as any).id).toBe(MOCK_STELLAR_ADDRESS);
  });
});
