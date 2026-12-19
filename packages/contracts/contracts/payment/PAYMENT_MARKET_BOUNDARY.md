# Payment vs Market Contract Boundary

## Purpose

Both `payment` and `market` implement fee collection and fund-locking primitives.
This document defines the boundary so contributors do not duplicate logic when
extending either contract.

## Division of Responsibility

| Concern                     | `payment`                                             | `market`                                              |
| --------------------------- | ----------------------------------------------------- | ----------------------------------------------------- |
| Direct single-shot transfer | `pay`                                                 | `tip`                                                 |
| Locked funds (milestone)    | `lock_payment` / `release_payment` / `refund_payment` | `create_escrow` / `release_escrow` / `cancel_escrow`  |
| Multi-party approval        | —                                                     | `create_multisig_escrow` / `approve_multisig_release` |
| Arbitration                 | —                                                     | `request_arbitration` / `resolve_arbitration`         |
| Batch operations            | `batch_release_payment`                               | `batch_release_escrow`                                |
| Fee collection              | ✓ (on `pay` and `release_payment`)                    | ✓ (on `tip` and `release_escrow`)                     |

## Why Two Contracts Exist

`market` was the original contract covering the tip/escrow flow for the
bluecollar marketplace. `payment` was added later as a simpler,
worker-facing milestone payment primitive that the job-registry contract
can call without taking on the full market surface (arbitration,
multi-sig, etc.).

The fee logic in both contracts is intentionally parallel (same
`split_fee` helper, same `MAX_FEE_BPS` cap) rather than shared through a
library so each contract remains independently deployable and upgradeable
without coordinating storage migrations.

## Rules for Contributors

1. **Do not add escrow or arbitration logic to `payment`.** Use `market`
   for flows that require dispute resolution.
2. **Do not add job-registry awareness to `market`.** `market` operates on
   anonymous `Symbol` ids; job semantics belong to `job_registry`.
3. **Fee constants** (`MAX_FEE_BPS = 500`) must stay identical in both
   contracts. If the cap changes, update both and bump the schema version
   of the changed contract.
4. **ABI and storage stability**: neither contract may rename, remove, or
   reorder existing public functions or `#[contracttype]` fields without a
   schema version bump and migration. See `MIGRATION.md` in
   `access_control/` for the migration pattern used across this codebase.
