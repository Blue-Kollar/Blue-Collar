/**
 * Formatting helpers for Stellar addresses, amounts and explorer links.
 *
 * Amount and address formatting is owned by @bluecollar/sdk (#2094). The
 * functions here keep the app's call signatures and delegate to the SDK, so
 * there is one implementation to fix or test.
 *
 * The Stellar SDK is intentionally NOT imported at the top level. It is a
 * heavy dependency, so it is loaded lazily via dynamic `import()` only inside
 * the functions that actually need it. This keeps the SDK in its own chunk and
 * out of the initial bundle (see issue #1791).
 */

// Subpath imports keep the SDK root (clients, Stellar SDK) out of this module.
import { explorerTxUrl, formatWalletAddress, formatXlmAmount } from "@bluecollar/sdk/utils/stellar";
import {
  MAINNET_HORIZON_URL,
  TESTNET_HORIZON_URL,
} from "@bluecollar/sdk/constants";

export { formatXlmAmount };

export type StellarNetwork = "testnet" | "public";

/**
 * Shorten a Stellar address for display, keeping enough of both ends that a
 * user can still verify it against a wallet: `GABCDE…WXYZ`.
 */
export function truncateStellarAddress(address: string, lead = 6, tail = 4): string {
  return formatWalletAddress(address, { prefixLength: lead, suffixLength: tail });
}

/** Build a stellar.expert transaction URL for the given network. */
export function stellarExplorerTxUrl(hash: string, network: StellarNetwork = "testnet"): string {
  return explorerTxUrl(hash, network === "public" ? "mainnet" : "testnet");
}

/**
 * Lazily load the Stellar SDK. The dynamic import keeps the SDK in a separate
 * chunk so it is only fetched when a caller actually needs it.
 */
export async function loadStellarSdk(): Promise<typeof import("@stellar/stellar-sdk")> {
  return import("@stellar/stellar-sdk");
}

/**
 * Validate a Stellar public key using the lazily-loaded SDK's checksum check.
 * Returns `false` for empty/invalid input rather than throwing.
 *
 * Note: the SDK's `isValidStellarAddress` checks shape only. This one verifies
 * the StrKey checksum, so it needs the lazily loaded Stellar SDK.
 */
export async function isValidStellarAddress(address: string): Promise<boolean> {
  if (!address) return false;
  const { StrKey } = await loadStellarSdk();
  return StrKey.isValidEd25519PublicKey(address);
}

/**
 * Build a Horizon server instance for the given network using the
 * lazily-loaded SDK. Callers should only invoke this when they need to talk to
 * Horizon, so the SDK chunk is not pulled in for pure formatting work.
 */
export async function createHorizonServer(
  network: StellarNetwork = "testnet",
): Promise<import("@stellar/stellar-sdk").Horizon.Server> {
  const { Horizon } = await loadStellarSdk();
  const url = network === "public" ? MAINNET_HORIZON_URL : TESTNET_HORIZON_URL;
  return new Horizon.Server(url);
}
