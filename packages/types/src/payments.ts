// Payments and tips.

// ─── Payments ─────────────────────────────────────────────────────────────────

export interface TipDTO {
  workerWallet: string;
  amount: string;
  memo?: string;
}

/** A tip as returned by the API (the record, not the request body). */
export interface Tip {
  id: string;
  amount: string;
  workerId: string;
  senderId: string;
  memo?: string;
  createdAt: string;
}
