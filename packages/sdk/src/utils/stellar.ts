/**
 * stellar.ts — canonical Stellar-domain utility functions.
 *
 * These were originally duplicated in packages/app/src/lib/utils.ts and
 * packages/app/src/lib/transactions.ts. Moved here so both app and any
 * future consumer (mobile, CLI) share a single implementation.
 *
 * Consolidated in #2094: amount and address helpers, and the explorer URL
 * builder, now live only here. App modules delegate to these.
 */

import { STELLAR_NETWORKS, type StellarNetworkName } from '../constants.js';

/** Stroops per XLM — Stellar's smallest unit. */
export const STROOPS_PER_XLM = 10_000_000n;

/** Maximum decimal precision for XLM amounts. */
export const MAX_DECIMAL_PLACES = 7;

export interface AddressTruncationOptions {
  /** Characters kept at the start. Defaults to 4. */
  prefixLength?: number;
  /** Characters kept at the end. Defaults to 4. */
  suffixLength?: number;
}

/**
 * Shorten a Stellar address for display: `GABC…WXYZ` with the default lengths.
 * Returns the input unchanged when the ellipsis would not make it shorter.
 */
export function formatWalletAddress(
  address: string,
  { prefixLength = 4, suffixLength = 4 }: AddressTruncationOptions = {},
): string {
  if (!address) return '';
  if (address.length <= prefixLength + suffixLength + 1) return address;
  return `${address.slice(0, prefixLength)}…${address.slice(-suffixLength)}`;
}

/**
 * Format a stroop amount (smallest unit) as a human-readable XLM string.
 * Uses en-US grouping unless a locale is given.
 */
export function formatXLM(stroops: number | bigint, locale: string = 'en-US'): string {
  const xlm = Number(stroops) / 10_000_000;
  return `${xlm.toLocaleString(locale, {
    minimumFractionDigits: 0,
    maximumFractionDigits: MAX_DECIMAL_PLACES,
  })} XLM`;
}

/**
 * Format a raw Horizon amount string (e.g. "12.5000000") for display.
 * Falls back to the original string when it isn't a finite number, so bad
 * data from the network shows through instead of rendering "NaN".
 */
export function formatXlmAmount(amount: string, fractionDigits = 2): string {
  const parsed = parseFloat(amount);
  return Number.isFinite(parsed) ? parsed.toFixed(fractionDigits) : amount;
}

/**
 * Build a stellar.expert transaction URL for the given network.
 * The base URL comes from the shared network constants (#2095).
 */
export function explorerTxUrl(hash: string, network: StellarNetworkName = 'testnet'): string {
  return `${STELLAR_NETWORKS[network].explorerTxBase}/${hash}`;
}

/**
 * Structural check for a Stellar ed25519 public key (G…) or a Soroban
 * contract id (C…). Does not import the Stellar SDK to stay tree-shakeable
 * for consumers that only need string validation. It checks shape only; use
 * StrKey from @stellar/stellar-sdk when the checksum must be verified.
 */
export function isValidStellarAddress(address: string): boolean {
  if (!address || typeof address !== 'string') return false;
  if (address.length !== 56) return false;
  if (!address.startsWith('G') && !address.startsWith('C')) return false;
  return /^[A-Z2-7]+$/.test(address);
}
