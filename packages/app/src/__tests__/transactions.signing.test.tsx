/**
 * transactions.signing.test.ts — rejection, timeout and success paths for
 * wallet signing (issue #2069).
 *
 * The wallet kit (Freighter) is mocked at the module boundary, so no browser
 * extension or network is touched. Timers use fake timers, so the 180 s
 * signing timeout runs instantly and deterministically.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import type { ReactNode } from 'react';

// ── Wallet kit mock (Freighter) ───────────────────────────────────────────────

const mockIsConnected = vi.hoisted(() => vi.fn());
const mockRequestAccess = vi.hoisted(() => vi.fn());
const mockGetAddress = vi.hoisted(() => vi.fn());
const mockGetNetwork = vi.hoisted(() => vi.fn());
const mockSignTransaction = vi.hoisted(() => vi.fn());

vi.mock('@stellar/freighter-api', () => ({
  isConnected: (...args: unknown[]) => mockIsConnected(...args),
  requestAccess: (...args: unknown[]) => mockRequestAccess(...args),
  getAddress: (...args: unknown[]) => mockGetAddress(...args),
  getNetwork: (...args: unknown[]) => mockGetNetwork(...args),
  signTransaction: (...args: unknown[]) => mockSignTransaction(...args),
}));

import { signWithWallet, SIGNING_TIMEOUT_MS, TransactionValidationError } from '@/lib/transactions';
import { WalletProvider, useWallet } from '@/context/WalletContext';

const ADDRESS = 'GBLUECOLLARTESTADDRESSAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

// A wallet that never answers (the user walked away from the popup).
const neverResponds = () => new Promise<never>(() => {});

// ── signWithWallet: pure helper ──────────────────────────────────────────────

describe('signWithWallet — success', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('resolves with the signed XDR and passes the unsigned XDR to the wallet', async () => {
    const sign = vi.fn().mockResolvedValue({ signedTxXdr: 'SIGNED_XDR' });

    await expect(signWithWallet('UNSIGNED_XDR', sign)).resolves.toBe('SIGNED_XDR');
    expect(sign).toHaveBeenCalledWith('UNSIGNED_XDR');
  });

  it('clears the timeout timer once the wallet has answered', async () => {
    const sign = vi.fn().mockResolvedValue({ signedTxXdr: 'SIGNED_XDR' });

    await signWithWallet('UNSIGNED_XDR', sign);

    expect(vi.getTimerCount()).toBe(0);
  });

  it('accepts a response that arrives just before a custom timeout', async () => {
    const sign = () =>
      new Promise<{ signedTxXdr: string }>((resolve) =>
        setTimeout(() => resolve({ signedTxXdr: 'LATE_BUT_IN_TIME' }), 1_000),
      );

    const pending = signWithWallet('UNSIGNED_XDR', sign, 5_000);
    await vi.advanceTimersByTimeAsync(1_000);

    await expect(pending).resolves.toBe('LATE_BUT_IN_TIME');
  });
});

describe('signWithWallet — user rejection', () => {
  it("throws SIGNING_REJECTED with the wallet's message when the user declines", async () => {
    const sign = vi.fn().mockResolvedValue({
      error: { message: 'User declined access' },
    });

    const err = await signWithWallet('UNSIGNED_XDR', sign).catch((e: unknown) => e);

    expect(err).toBeInstanceOf(TransactionValidationError);
    expect(err).toMatchObject({ code: 'SIGNING_REJECTED', message: 'User declined access' });
  });

  it('uses a generic message when the rejection carries no text', async () => {
    const sign = vi.fn().mockResolvedValue({ error: {} });

    await expect(signWithWallet('UNSIGNED_XDR', sign)).rejects.toMatchObject({
      code: 'SIGNING_REJECTED',
      message: 'Transaction was rejected in the wallet.',
    });
  });

  it('never returns an empty signature when the wallet omits signedTxXdr', async () => {
    const sign = vi.fn().mockResolvedValue({});

    await expect(signWithWallet('UNSIGNED_XDR', sign)).rejects.toMatchObject({
      code: 'SIGNING_REJECTED',
    });
  });

  it('propagates a thrown wallet error unchanged', async () => {
    const boom = new Error('Extension crashed');
    const sign = vi.fn().mockRejectedValue(boom);

    await expect(signWithWallet('UNSIGNED_XDR', sign)).rejects.toBe(boom);
  });
});

describe('signWithWallet — timeout', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('uses the 180 s transaction time-bound by default', () => {
    expect(SIGNING_TIMEOUT_MS).toBe(180_000);
  });

  it('throws SIGNING_TIMEOUT when the wallet never answers', async () => {
    const pending = signWithWallet('UNSIGNED_XDR', neverResponds);
    const assertion = expect(pending).rejects.toMatchObject({ code: 'SIGNING_TIMEOUT' });

    await vi.advanceTimersByTimeAsync(SIGNING_TIMEOUT_MS);

    await assertion;
  });

  it('does not time out before the deadline', async () => {
    const sign = () =>
      new Promise<{ signedTxXdr: string }>((resolve) =>
        setTimeout(() => resolve({ signedTxXdr: 'SIGNED' }), SIGNING_TIMEOUT_MS - 1),
      );

    const pending = signWithWallet('UNSIGNED_XDR', sign);
    await vi.advanceTimersByTimeAsync(SIGNING_TIMEOUT_MS - 1);

    await expect(pending).resolves.toBe('SIGNED');
  });

  it('honours a custom timeout', async () => {
    const pending = signWithWallet('UNSIGNED_XDR', neverResponds, 2_000);
    const assertion = expect(pending).rejects.toMatchObject({ code: 'SIGNING_TIMEOUT' });

    await vi.advanceTimersByTimeAsync(2_000);

    await assertion;
  });
});

// ── WalletContext.signTransaction: wiring into the helper ────────────────────

describe('WalletContext.signTransaction', () => {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <WalletProvider>{children}</WalletProvider>
  );

  beforeEach(() => {
    mockIsConnected.mockResolvedValue({ isConnected: true });
    mockRequestAccess.mockResolvedValue({ address: ADDRESS });
    mockGetAddress.mockResolvedValue({ address: ADDRESS });
    mockGetNetwork.mockResolvedValue({
      network: 'TESTNET',
      networkPassphrase: 'Test SDF Network ; September 2015',
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ json: async () => ({ balances: [] }) }));
  });

  async function connectedWallet() {
    const hook = renderHook(() => useWallet(), { wrapper });
    await act(async () => {
      await hook.result.current.connect();
    });
    return hook.result;
  }

  it('returns the signed XDR on success', async () => {
    mockSignTransaction.mockResolvedValue({ signedTxXdr: 'SIGNED_XDR', signerAddress: ADDRESS });
    const result = await connectedWallet();

    let signed: string | undefined;
    await act(async () => {
      signed = await result.current.signTransaction('UNSIGNED_XDR');
    });

    expect(signed).toBe('SIGNED_XDR');
  });

  it('rejects with SIGNING_REJECTED when Freighter reports a user rejection', async () => {
    mockSignTransaction.mockResolvedValue({ error: { message: 'User rejected the request' } });
    const result = await connectedWallet();

    await expect(
      act(async () => {
        await result.current.signTransaction('UNSIGNED_XDR');
      }),
    ).rejects.toMatchObject({ code: 'SIGNING_REJECTED', message: 'User rejected the request' });
  });
});
