/**
 * transactions.edge-cases.test.ts — behaviour tests for the wallet/transaction
 * helpers in `@/lib/transactions` that `transactions.test.ts` does not pin
 * down (issue #1990).
 *
 * The module is the seam that the refactor separates into build / sign /
 * submit stages, so these tests lock in the observable behaviour that must
 * survive that split: error codes, constants, summary shape, and the tamper
 * comparison. XDR parsing is replaced by an in-memory fake so the tests do not
 * depend on real envelope fixtures.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as StellarSdk from '@stellar/stellar-sdk';
import {
  validateNetwork,
  validateDestination,
  validateContractId,
  validateAmount,
  assertXdrNotTampered,
  buildTransactionSummary,
  TransactionValidationError,
  NETWORKS,
  MAX_DECIMAL_PLACES,
  MIN_AMOUNT_XLM,
  STROOPS_PER_XLM,
} from '@/lib/transactions';
import { TESTNET_PASSPHRASE, MAINNET_PASSPHRASE } from '@bluecollar/sdk';

// ---------------------------------------------------------------------------
// XDR parsing is replaced by an in-memory fake. Each fake "transaction" keeps
// its body string; toXDR() returns the body, so equal bodies compare equal.
// ---------------------------------------------------------------------------

const mockFromXDR = vi.hoisted(() => vi.fn());

vi.mock('@stellar/stellar-sdk', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@stellar/stellar-sdk')>();
  return {
    ...actual,
    TransactionBuilder: {
      ...actual.TransactionBuilder,
      fromXDR: (...args: unknown[]) => mockFromXDR(...args),
    },
  };
});

interface FakeOp {
  type: string;
  amount?: string;
  destination?: string;
  asset?: { code?: string };
}

function fakeTx(opts: {
  body?: string;
  fee?: string;
  source?: string;
  operations?: FakeOp[];
  passphrase?: string;
}) {
  const tx = {
    body: opts.body ?? 'body',
    fee: opts.fee ?? '100',
    source: opts.source ?? 'GSOURCE',
    operations: opts.operations ?? [],
    networkPassphrase: opts.passphrase ?? TESTNET_PASSPHRASE,
    signatures: [] as unknown[],
    toXDR() {
      return this.body;
    },
  };
  return tx;
}

/** A valid 32-byte contract strkey (C…). */
const VALID_CONTRACT = StellarSdk.StrKey.encodeContract(Buffer.alloc(32, 1));
/** A valid ed25519 public key (G…). */
const VALID_G = StellarSdk.StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 2));

beforeEach(() => {
  mockFromXDR.mockReset();
});

// ---------------------------------------------------------------------------
// Constants and error type
// ---------------------------------------------------------------------------

describe('exported constants', () => {
  it('re-exports the SDK precision and minimum values', () => {
    expect(Number(STROOPS_PER_XLM)).toBe(10_000_000);
    expect(MAX_DECIMAL_PLACES).toBe(7);
    expect(MIN_AMOUNT_XLM).toBeGreaterThan(0);
  });

  it('maps each network name to its passphrase', () => {
    expect(NETWORKS.TESTNET.passphrase).toBe(TESTNET_PASSPHRASE);
    expect(NETWORKS.MAINNET.passphrase).toBe(MAINNET_PASSPHRASE);
  });
});

describe('TransactionValidationError', () => {
  it('is an Error carrying its code and a stable name', () => {
    const err = new TransactionValidationError('boom', 'WRONG_NETWORK');
    expect(err).toBeInstanceOf(Error);
    expect(err).toBeInstanceOf(TransactionValidationError);
    expect(err.name).toBe('TransactionValidationError');
    expect(err.code).toBe('WRONG_NETWORK');
    expect(err.message).toBe('boom');
  });
});

// ---------------------------------------------------------------------------
// validateNetwork
// ---------------------------------------------------------------------------

describe('validateNetwork — normalisation', () => {
  it('ignores surrounding whitespace in the wallet network name', () => {
    expect(() => validateNetwork('  testnet  ', 'TESTNET')).not.toThrow();
  });

  it('rejects an undefined network', () => {
    expect(() => validateNetwork(undefined, 'MAINNET')).toThrow(TransactionValidationError);
  });

  it("reports 'unknown' in the message when the wallet network is missing", () => {
    try {
      validateNetwork(null, 'TESTNET');
      expect.unreachable('expected validateNetwork to throw');
    } catch (err) {
      expect((err as TransactionValidationError).message).toContain('"unknown"');
      expect((err as TransactionValidationError).code).toBe('WRONG_NETWORK');
    }
  });

  it('rejects an empty string', () => {
    expect(() => validateNetwork('', 'TESTNET')).toThrow(TransactionValidationError);
  });
});

// ---------------------------------------------------------------------------
// validateDestination
// ---------------------------------------------------------------------------

describe('validateDestination — address kinds', () => {
  it('accepts a Soroban contract address (C…)', () => {
    expect(() => validateDestination(VALID_CONTRACT)).not.toThrow();
  });

  it('rejects a G-address with a corrupted checksum', () => {
    const corrupted = VALID_G.slice(0, -1) + (VALID_G.endsWith('A') ? 'B' : 'A');
    expect(() => validateDestination(corrupted)).toThrow(
      expect.objectContaining({ code: 'INVALID_DESTINATION' }),
    );
  });

  it('rejects a non-string value', () => {
    expect(() => validateDestination(42 as unknown as string)).toThrow(
      expect.objectContaining({ code: 'INVALID_DESTINATION' }),
    );
  });

  it('truncates the address in the error message', () => {
    try {
      validateDestination('GABCDEFGHIJKLMNOPQRSTUVWXYZ');
      expect.unreachable('expected validateDestination to throw');
    } catch (err) {
      expect((err as Error).message).toContain('"GABCDEFGHI…"');
    }
  });
});

// ---------------------------------------------------------------------------
// validateContractId
// ---------------------------------------------------------------------------

describe('validateContractId — allowlist edge cases', () => {
  it('rejects every contract when the allowlist is empty', () => {
    expect(() => validateContractId(VALID_CONTRACT, [])).toThrow(
      expect.objectContaining({ code: 'INVALID_CONTRACT' }),
    );
  });

  it('matches case-sensitively against the allowlist', () => {
    expect(() => validateContractId('CABC', ['cabc'])).toThrow(TransactionValidationError);
  });
});

// ---------------------------------------------------------------------------
// validateAmount
// ---------------------------------------------------------------------------

describe('validateAmount — numeric inputs', () => {
  it('accepts a numeric (non-string) amount and returns it unchanged', () => {
    expect(validateAmount(2.5)).toBe(2.5);
  });

  it('rejects a numeric amount with more than 7 decimal places', () => {
    expect(() => validateAmount(0.123456789)).toThrow(
      expect.objectContaining({ code: 'INVALID_AMOUNT' }),
    );
  });

  it('rejects Infinity', () => {
    expect(() => validateAmount(Infinity)).toThrow(
      expect.objectContaining({ code: 'INVALID_AMOUNT' }),
    );
  });

  it('returns the parsed number for a numeric string', () => {
    expect(validateAmount('12.5')).toBe(12.5);
  });

  it('names the minimum and precision limits in its error messages', () => {
    expect(() => validateAmount(0)).toThrow(`at least ${MIN_AMOUNT_XLM} XLM`);
    expect(() => validateAmount('1.00000001')).toThrow(
      `more than ${MAX_DECIMAL_PLACES} decimal places`,
    );
  });
});

// ---------------------------------------------------------------------------
// buildTransactionSummary
// ---------------------------------------------------------------------------

describe('buildTransactionSummary', () => {
  it('summarises a payment: primary payment fields and XLM default asset', () => {
    mockFromXDR.mockReturnValue(
      fakeTx({
        source: 'GPAYER',
        fee: '200',
        operations: [{ type: 'payment', amount: '5.0000000', destination: 'GDEST', asset: {} }],
      }),
    );

    const summary = buildTransactionSummary('xdr', TESTNET_PASSPHRASE);

    expect(summary.type).toBe('payment');
    expect(summary.from).toBe('GPAYER');
    expect(summary.to).toBe('GDEST');
    expect(summary.amountDisplay).toBe('5.0000000 XLM');
    expect(summary.operations).toEqual([
      { type: 'payment', description: 'Pay 5.0000000 XLM to GDEST' },
    ]);
  });

  it('uses the asset code instead of XLM for non-native payments', () => {
    mockFromXDR.mockReturnValue(
      fakeTx({
        operations: [
          { type: 'payment', amount: '1', destination: 'GDEST', asset: { code: 'USDC' } },
        ],
      }),
    );
    expect(buildTransactionSummary('xdr', TESTNET_PASSPHRASE).amountDisplay).toBe('1 USDC');
  });

  it('classifies a contract invocation and leaves the amount empty', () => {
    mockFromXDR.mockReturnValue(fakeTx({ operations: [{ type: 'invokeHostFunction' }] }));

    const summary = buildTransactionSummary('xdr', TESTNET_PASSPHRASE);

    expect(summary.type).toBe('contract_call');
    expect(summary.to).toBe('');
    expect(summary.amountDisplay).toBe('');
    expect(summary.operations).toEqual([
      { type: 'contract_call', description: 'Invoke smart contract function' },
    ]);
  });

  it('describes unrecognised operations generically', () => {
    mockFromXDR.mockReturnValue(fakeTx({ operations: [{ type: 'changeTrust' }] }));

    const summary = buildTransactionSummary('xdr', TESTNET_PASSPHRASE);

    expect(summary.type).toBe('unknown');
    expect(summary.operations).toEqual([
      { type: 'changeTrust', description: 'Operation: changeTrust' },
    ]);
  });

  it("reports type 'unknown' when there are no operations", () => {
    mockFromXDR.mockReturnValue(fakeTx({ operations: [] }));
    const summary = buildTransactionSummary('xdr', TESTNET_PASSPHRASE);
    expect(summary.type).toBe('unknown');
    expect(summary.operations).toEqual([]);
  });

  it('formats the fee in XLM with seven decimal places', () => {
    mockFromXDR.mockReturnValue(fakeTx({ fee: '100' }));
    expect(buildTransactionSummary('xdr', TESTNET_PASSPHRASE).fee).toBe('0.0000100 XLM');
  });

  it('labels the network from the passphrase, or UNKNOWN for other networks', () => {
    mockFromXDR.mockReturnValue(fakeTx({}));
    expect(buildTransactionSummary('xdr', TESTNET_PASSPHRASE).networkName).toBe('TESTNET');
    expect(buildTransactionSummary('xdr', MAINNET_PASSPHRASE).networkName).toBe('MAINNET');
    expect(buildTransactionSummary('xdr', 'Some Private Net').networkName).toBe('UNKNOWN');
  });

  it('parses the XDR with the supplied passphrase', () => {
    mockFromXDR.mockReturnValue(fakeTx({}));
    buildTransactionSummary('xdr-value', MAINNET_PASSPHRASE);
    expect(mockFromXDR).toHaveBeenCalledWith('xdr-value', MAINNET_PASSPHRASE);
  });
});

// ---------------------------------------------------------------------------
// assertXdrNotTampered
// ---------------------------------------------------------------------------

describe('assertXdrNotTampered — comparison', () => {
  /** Make fromXDR return a fake whose body is the XDR string itself. */
  function parseAsBody() {
    mockFromXDR.mockImplementation((xdr: string) => fakeTx({ body: xdr }));
  }

  it('passes when the signed transaction body matches the original', () => {
    parseAsBody();
    expect(() => assertXdrNotTampered('same-body', 'same-body', TESTNET_PASSPHRASE)).not.toThrow();
  });

  it('throws TAMPERED_XDR with a refusal message when bodies differ', () => {
    parseAsBody();
    try {
      assertXdrNotTampered('original-body', 'changed-body', TESTNET_PASSPHRASE);
      expect.unreachable('expected assertXdrNotTampered to throw');
    } catch (err) {
      expect(err).toBeInstanceOf(TransactionValidationError);
      expect((err as TransactionValidationError).code).toBe('TAMPERED_XDR');
      expect((err as Error).message).toContain('Refusing to submit');
    }
  });

  it('throws TAMPERED_XDR when the signed XDR cannot be parsed', () => {
    mockFromXDR
      .mockImplementationOnce(() => fakeTx({ body: 'original' }))
      .mockImplementationOnce(() => {
        throw new Error('bad xdr');
      });
    expect(() => assertXdrNotTampered('original', 'garbage', TESTNET_PASSPHRASE)).toThrow(
      expect.objectContaining({ code: 'TAMPERED_XDR' }),
    );
  });

  it('throws TAMPERED_XDR when the original XDR cannot be parsed', () => {
    mockFromXDR.mockImplementation(() => {
      throw new Error('bad xdr');
    });
    expect(() => assertXdrNotTampered('garbage', 'garbage', TESTNET_PASSPHRASE)).toThrow(
      expect.objectContaining({ code: 'TAMPERED_XDR' }),
    );
  });
});
