/**
 * transactions.ts — wallet & transaction signing safety helpers
 * Closes #823
 *
 * Responsibilities:
 *  - Validate the target network matches the expected passphrase
 *  - Validate the destination contract/wallet before signing
 *  - Guard against decimal/amount mistakes (7 decimal places max for Stellar)
 *  - Build human-readable transaction summaries shown to users before signing
 *  - Detect tampered XDR (re-parse and compare) before submitting
 */

import * as StellarSdk from '@stellar/stellar-sdk';
import {
  HORIZON_URL,
  SOROBAN_RPC_URL,
  EXPLORER_TX_BASE,
  NETWORK_PASSPHRASE,
} from '@/config/stellar';
import {
  TESTNET_PASSPHRASE,
  MAINNET_PASSPHRASE,
  STROOPS_PER_XLM,
  XLM_DECIMAL_PLACES,
  MIN_XLM_AMOUNT,
} from '@bluecollar/sdk';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/**
 * Network configuration table.  Runtime URLs are sourced from
 * src/config/stellar.ts which reads NEXT_PUBLIC_STELLAR_* environment
 * variables, so testnet/mainnet switching requires only an env-var change.
 * Closes #1207
 */
export const NETWORKS = {
  TESTNET: {
    passphrase: TESTNET_PASSPHRASE,
    horizonUrl: HORIZON_URL,
    sorobanRpc: SOROBAN_RPC_URL,
    explorer: `${EXPLORER_TX_BASE}`,
  },
  MAINNET: {
    passphrase: MAINNET_PASSPHRASE,
    horizonUrl: HORIZON_URL,
    sorobanRpc: SOROBAN_RPC_URL,
    explorer: `${EXPLORER_TX_BASE}`,
  },
} as const;

export type NetworkName = keyof typeof NETWORKS;

/** Stroops per XLM — imported from @bluecollar/sdk (#1295) */
export { STROOPS_PER_XLM };
/** Maximum XLM decimal precision — imported from @bluecollar/sdk (#1295) */
export const MAX_DECIMAL_PLACES = XLM_DECIMAL_PLACES;
/** Minimum non-dust amount in XLM — imported from @bluecollar/sdk (#1295) */
export const MIN_AMOUNT_XLM = MIN_XLM_AMOUNT;

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export class TransactionValidationError extends Error {
  constructor(
    message: string,
    public readonly code:
      | 'WRONG_NETWORK'
      | 'INVALID_DESTINATION'
      | 'INVALID_AMOUNT'
      | 'TAMPERED_XDR'
      | 'INVALID_CONTRACT'
      | 'SIGNING_REJECTED'
      | 'SIGNING_TIMEOUT',
  ) {
    super(message);
    this.name = 'TransactionValidationError';
  }
}

// ---------------------------------------------------------------------------
// Validation helpers
// ---------------------------------------------------------------------------

/**
 * Validate that the supplied Freighter network string matches the expected
 * network for this deployment.  Throws if mismatched.
 */
export function validateNetwork(
  freighterNetwork: string | null | undefined,
  expected: NetworkName,
): void {
  const normalised = freighterNetwork?.toUpperCase().trim();
  if (normalised !== expected) {
    throw new TransactionValidationError(
      `Wrong network. Wallet is on "${freighterNetwork ?? 'unknown'}" but this app requires "${expected}". Switch your Freighter wallet to ${expected} and try again.`,
      'WRONG_NETWORK',
    );
  }
}

/**
 * Validate a Stellar public key (G…) or contract address.
 * Throws for invalid or obviously spoofed addresses.
 */
export function validateDestination(address: string): void {
  if (!address || typeof address !== 'string') {
    throw new TransactionValidationError('Destination address is missing.', 'INVALID_DESTINATION');
  }
  try {
    StellarSdk.StrKey.decodeEd25519PublicKey(address);
  } catch {
    // Also accept Soroban contract IDs (C…)
    try {
      StellarSdk.StrKey.decodeContract(address);
    } catch {
      throw new TransactionValidationError(
        `Invalid destination address: "${address.slice(0, 10)}…"`,
        'INVALID_DESTINATION',
      );
    }
  }
}

/**
 * Validate a contract address against an allowlist of known contracts.
 * Throws if the address is not in the list.
 */
export function validateContractId(contractId: string, allowedContractIds: string[]): void {
  if (!allowedContractIds.includes(contractId)) {
    throw new TransactionValidationError(
      `Contract "${contractId.slice(0, 10)}…" is not a recognised BlueCollar contract. Refusing to sign.`,
      'INVALID_CONTRACT',
    );
  }
}

/**
 * Validate a payment amount:
 *  - Must be a finite positive number
 *  - Must not exceed 7 decimal places (Stellar precision)
 *  - Must be at least MIN_AMOUNT_XLM
 */
export function validateAmount(amount: string | number): number {
  const n = typeof amount === 'string' ? parseFloat(amount) : amount;

  if (!isFinite(n) || isNaN(n)) {
    throw new TransactionValidationError('Amount must be a valid number.', 'INVALID_AMOUNT');
  }
  if (n < MIN_AMOUNT_XLM) {
    throw new TransactionValidationError(
      `Amount must be at least ${MIN_AMOUNT_XLM} XLM.`,
      'INVALID_AMOUNT',
    );
  }

  // Enforce 7-decimal precision by checking the string representation
  const str = typeof amount === 'string' ? amount : amount.toString();
  const decimalPart = str.split('.')[1] ?? '';
  if (decimalPart.length > MAX_DECIMAL_PLACES) {
    throw new TransactionValidationError(
      `Amount has more than ${MAX_DECIMAL_PLACES} decimal places. Stellar supports a maximum of ${MAX_DECIMAL_PLACES} decimal places.`,
      'INVALID_AMOUNT',
    );
  }

  return n;
}

// ---------------------------------------------------------------------------
// Transaction summary (human-readable)
// ---------------------------------------------------------------------------

export interface TransactionSummary {
  type: 'payment' | 'contract_call' | 'unknown';
  from: string;
  to: string;
  /** Display amount (e.g. "5.0000000 XLM") */
  amountDisplay: string;
  networkName: string;
  networkPassphrase: string;
  fee: string;
  /** Full list of operations for display */
  operations: OperationSummary[];
}

export interface OperationSummary {
  type: string;
  description: string;
}

/**
 * Parse an XDR envelope and return a human-readable summary.
 * Used to display "what you're signing" before calling signTransaction.
 */
export function buildTransactionSummary(
  xdr: string,
  networkPassphrase: string,
): TransactionSummary {
  const tx = StellarSdk.TransactionBuilder.fromXDR(
    xdr,
    networkPassphrase,
  ) as StellarSdk.Transaction;
  const ops = tx.operations;

  const networkName =
    networkPassphrase === NETWORKS.TESTNET.passphrase
      ? 'TESTNET'
      : networkPassphrase === NETWORKS.MAINNET.passphrase
        ? 'MAINNET'
        : 'UNKNOWN';

  const operationSummaries: OperationSummary[] = ops.map((op: StellarSdk.Operation) => {
    switch (op.type) {
      case 'payment': {
        const p = op as StellarSdk.Operation.Payment;
        return {
          type: 'payment',
          description: `Pay ${p.amount} ${p.asset.code ?? 'XLM'} to ${p.destination}`,
        };
      }
      case 'invokeHostFunction':
        return {
          type: 'contract_call',
          description: 'Invoke smart contract function',
        };
      default:
        return { type: op.type, description: `Operation: ${op.type}` };
    }
  });

  // Extract primary payment details for the summary card
  const primaryOp = ops[0];
  let type: TransactionSummary['type'] = 'unknown';
  let to = '';
  let amountDisplay = '';

  if (primaryOp?.type === 'payment') {
    const p = primaryOp as StellarSdk.Operation.Payment;
    type = 'payment';
    to = p.destination;
    amountDisplay = `${p.amount} ${p.asset.code ?? 'XLM'}`;
  } else if (primaryOp?.type === 'invokeHostFunction') {
    type = 'contract_call';
  }

  const fee = `${(Number(tx.fee) / 1e7).toFixed(7)} XLM`;

  return {
    type,
    from: (tx as StellarSdk.Transaction).source,
    to,
    amountDisplay,
    networkName,
    networkPassphrase,
    fee,
    operations: operationSummaries,
  };
}

// ---------------------------------------------------------------------------
// Tamper detection
// ---------------------------------------------------------------------------

/**
 * Verify that a signed XDR has not been tampered with between building and
 * signing: re-parse the signed envelope and compare the inner transaction
 * against the original XDR's inner transaction.
 *
 * Throws TransactionValidationError("TAMPERED_XDR") if the payloads differ.
 */
export function assertXdrNotTampered(
  originalXdr: string,
  signedXdr: string,
  networkPassphrase: string,
): void {
  let original: StellarSdk.Transaction | StellarSdk.FeeBumpTransaction;
  let signed: StellarSdk.Transaction | StellarSdk.FeeBumpTransaction;

  try {
    original = StellarSdk.TransactionBuilder.fromXDR(originalXdr, networkPassphrase);
    signed = StellarSdk.TransactionBuilder.fromXDR(signedXdr, networkPassphrase);
  } catch {
    throw new TransactionValidationError(
      'Could not parse transaction XDR for tamper check.',
      'TAMPERED_XDR',
    );
  }

  // Compare serialised forms of the inner (unsigned) transaction.
  // A tampered wallet would modify operations, amounts, or destination.
  const originalUnsigned = stripSignatures(original);
  const signedUnsigned = stripSignatures(signed);

  if (originalUnsigned !== signedUnsigned) {
    throw new TransactionValidationError(
      'Transaction was modified after it was built. The signed XDR does not match the original. Refusing to submit.',
      'TAMPERED_XDR',
    );
  }
}

// ---------------------------------------------------------------------------
// Wallet signing with rejection and timeout handling
// ---------------------------------------------------------------------------

/**
 * How long we wait for the wallet to return a signature. Matches the
 * transaction time-bound used when building payments (180 s), so a signature
 * arriving later would be rejected by the network anyway.
 */
export const SIGNING_TIMEOUT_MS = 180_000;

/** Shape of the result returned by the wallet's signTransaction call. */
export interface WalletSignResult {
  signedTxXdr?: string;
  error?: { message?: string };
}

/**
 * Ask the wallet to sign `xdr` and normalise the outcome.
 *
 * - Success: resolves with the signed XDR.
 * - User rejection: Freighter reports this as `{ error }` rather than throwing;
 *   it is surfaced as SIGNING_REJECTED instead of returning an empty signature.
 * - No response within `timeoutMs`: rejects with SIGNING_TIMEOUT and the timer
 *   is cleared so nothing is left pending.
 */
export async function signWithWallet(
  xdr: string,
  sign: (xdr: string) => Promise<WalletSignResult>,
  timeoutMs: number = SIGNING_TIMEOUT_MS,
): Promise<string> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(
        new TransactionValidationError(
          'The wallet did not respond in time. Please try again.',
          'SIGNING_TIMEOUT',
        ),
      );
    }, timeoutMs);
  });

  let result: WalletSignResult;
  try {
    result = await Promise.race([sign(xdr), timedOut]);
  } finally {
    clearTimeout(timer);
  }

  if (result.error) {
    throw new TransactionValidationError(
      result.error.message || 'Transaction was rejected in the wallet.',
      'SIGNING_REJECTED',
    );
  }
  if (!result.signedTxXdr) {
    throw new TransactionValidationError(
      'The wallet returned no signed transaction.',
      'SIGNING_REJECTED',
    );
  }
  return result.signedTxXdr;
}

/** Return the XDR of a transaction without its signature decorators for comparison. */
function stripSignatures(tx: StellarSdk.Transaction | StellarSdk.FeeBumpTransaction): string {
  // Clone via XDR round-trip, clear signatures, re-serialise
  const cloned = StellarSdk.TransactionBuilder.fromXDR(
    tx.toXDR(),
    tx instanceof StellarSdk.Transaction ? tx.networkPassphrase : NETWORK_PASSPHRASE,
  ) as StellarSdk.Transaction;
  cloned.signatures = [];
  return cloned.toXDR();
}
