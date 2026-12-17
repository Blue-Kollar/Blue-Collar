# ADR 0003: On-chain vs Off-chain Data Ownership

- **Status**: Accepted
- **Date**: 2026-12-17
- **Related**: [ADR 0001](./0001-monorepo-package-boundaries.md), [ADR 0002](./0002-soroban-contract-upgrade-strategy.md), [Database Schema](../DATABASE_SCHEMA.md), [Event Indexing Guide](../EVENT_INDEXING_GUIDE.md), [Contracts Reference](../CONTRACTS.md)

## Context

BlueCollar stores protocol state in two places:

- **Stellar Soroban contracts** (`packages/contracts`): the record for value
  (escrowed funds, tips, pool balances) and for a small set of identity and
  curation facts.
- **PostgreSQL via Prisma** (`packages/api/prisma/schema.prisma`): the application
  database. It holds profiles, messages, notifications, analytics, an append-only
  copy of contract events and the indexer cursor.

Contributors need one answer to "where does this fact live?". This ADR records
that answer and the rules the event indexer follows.

## Decision

### 1. Ownership rule

A fact is **on-chain** when it decides money, or when a contract enforces it.
Everything else is **off-chain**. Funds are never stored as balances in the
database.

### 2. Entity map

| Entity | Home | Database representation | Notes |
|---|---|---|---|
| Worker identity and registration | On-chain (`registry`) | `Worker.stellarContractId` links the row to the on-chain worker ID | The contract documents that the worker `id` matches the off-chain row ID. Profile text, photos and location are off-chain. |
| Worker storage TTL | On-chain (`registry`) | none | Extended on write, or with `extend_worker_ttl`. |
| Escrow (`market`) | On-chain for funds | `EscrowRecord`, `EscrowDispute` | The API repository (`escrow.repository.ts`) writes status fields. The indexer does not update these rows. |
| Tips | On-chain (`market`) | `WorkerTipEvent` | Recorded by the analytics worker service. |
| Disputes (`dispute`) | Outcome on-chain; evidence off-chain | `Dispute` | Evidence is stored off-chain. The contract keeps evidence references (`disputer_evidence`, `respondent_evidence`). |
| Insurance pool (`insurance_pool`) | On-chain | `InsuranceDocument` holds supporting files only | Pool balances and claim payouts are not stored in the database. |
| Reviews, helpful votes | Off-chain | `Review`, `ReviewHelpful` | Not contract state. |
| Jobs, applications, bookings, messages | Off-chain | `Job`, `JobApplication`, `Booking`, `Conversation`, `Message` | Coordination data. |
| Users, sessions, devices | Off-chain | `User`, `RefreshToken`, `PushSubscription` | Wallet addresses are linked through `StellarAccount`. |
| Notifications, analytics, audit | Off-chain | `Notification`, `WorkerAnalytics`, `SearchAnalytics`, `AuditLog` | Operational or derived data. |
| Raw contract events | On-chain source | `ContractEvent` | Stored by the indexer. |
| Indexer progress | Off-chain | `EventIndexerCursor` | One row per `contractId`. |

### 3. Indexer reconciliation rules

Implemented in `packages/api/src/services/indexer.service.ts`.

1. **Idempotent ingest.** `ingestContractEvent` upserts on the unique key
   `(contractId, ledger, txIndex, eventIndex)`. Replaying a ledger range does not
   create duplicate events.
2. **Batch ingest.** `ingestBatch` writes a list of events and returns the count
   written. Because each write is an upsert, a retried batch is safe.
3. **Monotonic cursor.** `updateCursor` moves `EventIndexerCursor` only when the
   new `(ledger, txIndex)` is ahead of the stored pair. A stale update is ignored.
4. **Startup reconciliation.** `reconcileEvents(contractId)` runs at startup. If
   the newest stored event is ahead of the cursor, the cursor moves forward to it.
5. **Backpressure.** When the indexer lags the chain head by more than
   `MAX_LAG_BACKPRESSURE` ledgers (500), ingestion pauses. The
   `indexer_lag_ledgers` gauge reports the lag.

### 4. Writes that depend on the chain

Wallet flows go through the API in this order: `POST /wallet/build-tx` builds the
transaction, the client signs it, and `POST /wallet/broadcast` submits it. The
database is updated by the API handlers for the relevant domain. Where a domain
row must reflect a confirmed on-chain result, the code in that domain is the
reference for the exact order of writes.

## Consequences

### Positive
- The rules for event replay are idempotent and monotonic, so a restart or a
  replay does not duplicate or rewind state.
- Off-chain data (profiles, messages) changes without a contract upgrade.

### Trade-offs
- The database can trail the chain by up to the backpressure threshold.
- Because the indexer does not overwrite domain rows, the API and the indexer can
  disagree about a status. This is a known gap. Reconciling domain rows against
  events is not implemented.
- A new on-chain fact needs an entry in the entity map before the API depends on
  it.

## Open items

- Escrow status is written by the API, not derived from events. A future change
  should decide whether events become the source of truth for escrow status.
