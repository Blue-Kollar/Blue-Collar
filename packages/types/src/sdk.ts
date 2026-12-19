// Stellar / SDK result types.

import type { TxStatusValue } from './status.js';

// ─── Stellar/SDK types ───────────────────────────────────────────────────────

export interface AccountInfo {
  publicKey: string;
  balance: number;
  sequence: bigint;
}

export interface BroadcastResult {
  txHash: string;
  txId: string;
}

export interface TxStatus {
  status: TxStatusValue;
  resultCode?: string;
}

export interface WorkerRegistration {
  workerId: string;
  contractId: string;
}

export interface ReputationSync {
  workerId: string;
  avgRating: number;
  reviewCount: number;
  reputation: number;
}

export interface SdkConfig {
  horizonUrl: string;
  registryContractId?: string;
  marketContractId?: string;
  network: 'testnet' | 'mainnet';
}
