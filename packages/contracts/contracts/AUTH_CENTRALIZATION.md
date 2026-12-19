# Auth-check centralization (Issue #1353)

## Inventory

Authorization patterns found duplicated across contracts under
`packages/contracts/contracts`:

| Pattern                                                              | Previous locations                                                                                                                          |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| "caller holds role X"                                                | `escrow/src/logic.rs` (`require_role`), `job_registry`, `access_control`, `dispute`, `market` — each re-implemented an `members.iter().any( | m   | m == caller)`loop after`caller.require_auth()` |
| "caller is admin"                                                    | `registry`, `payment`, `insurance_pool` — ad-hoc `caller == admin` checks                                                                   |
| "caller is one of two parties" (depositor/beneficiary, buyer/seller) | `escrow::do_dispute`, `job_registry` job-completion checks, `dispute` evidence submission                                                   |
| "caller is the resource owner OR an admin"                           | `escrow::do_release`, `escrow::do_cancel`, `job_registry` job cancellation                                                                  |
| "contract is not paused"                                             | every contract with a `pause`/`unpause` entrypoint                                                                                          |

## What changed

`bluecollar_types::helpers` (`packages/contracts/contracts/types/src/helpers.rs`)
was already the shared crate every contract depends on (via
`use bluecollar_types::{helpers, ContractError};`), and already centralized
`require_role`, `require_admin`, and `require_not_paused`. This effort adds
the two remaining duplicated patterns to that module:

- `helpers::require_party(caller, party_a, party_b)` — caller must be one of
  two addresses. Replaces ad-hoc `caller == a || caller == b` checks.
- `helpers::require_owner_or_role(caller, primary, admins)` — caller must be
  the primary address or a member of an admin/role list. Replaces ad-hoc
  `is_owner || is_admin` checks.

Both call `caller.require_auth()` internally (consistent with the existing
`require_role`/`require_admin` helpers), so a missing signature is rejected
before the ownership/role comparison runs.

## Migrated in this change

- `escrow::do_release` — owner-or-admin check → `require_owner_or_role`
- `escrow::do_cancel` — owner-or-admin family check documented as the next
  candidate (kept local because it also folds in an expiry condition; see
  inline comment)
- `escrow::do_dispute` — two-party check → `require_party`

## Remaining migration (tracked, not yet done in this PR)

`job_registry`, `access_control`, `dispute`, and `market` still contain
locally-duplicated versions of the same "party" and "owner-or-admin"
patterns identified above. They should be migrated to
`helpers::require_party` / `helpers::require_owner_or_role` in a follow-up
PR using the same mechanical substitution applied to `escrow` here — no new
shared helpers should be required. Each entrypoint should keep (or gain) a
`try_*` unauthorized-caller test, following the existing
`test_upgrade_requires_upgrader_role`-style tests already present in
`escrow/src/test.rs`.

## Tests

`packages/contracts/contracts/types/src/helpers.rs` gained unit tests for
both new helpers (`require_party_*`, `require_owner_or_role_*`), covering
the authorized-owner, authorized-admin, and rejected-stranger cases.

## Roles, pause and upgrade (reference)

This section documents the authorization model as the code implements it today.
Source of truth: `packages/contracts/contracts/<contract>/src/lib.rs` and
`packages/contracts/contracts/types/src/helpers.rs`.

### Roles

Roles are stored per contract as a list of addresses. The role names are the
`ROLE_*` string constants in each contract (for example `ROLE_ADMIN`,
`ROLE_PAUSER`, `ROLE_UPGRADER` in `registry/src/storage.rs`).

| Role                                                                                                    | Grants                                                                 |
| ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `ROLE_ADMIN`                                                                                            | Migrations (`migrate`), and admin operations that are role-gated.      |
| `ROLE_PAUSER`                                                                                           | `pause` and `unpause`.                                                 |
| `ROLE_UPGRADER`                                                                                         | `upgrade`, and for `registry`, `propose_upgrade` and `cancel_upgrade`. |
| Domain roles (for example `ROLE_ARBITRATOR`, `ROLE_CLAIMS_MGR`, `ROLE_CURATOR_MGR`, `ROLE_DISPUTE_MGR`) | Domain operations in the owning contract.                              |

Role management:

- `grant_role(caller, role, account)` and `revoke_role(caller, role, account)` are
  exposed by `registry`, `market`, `escrow`, `reputation` and `insurance_pool`.
- The caller must hold the role that governs the change. The helper
  `require_role` calls `caller.require_auth()` first, so a missing signature is
  rejected before the membership check runs. A non-member gets `MissingRole`.

### Pause

- `registry::pause` and `registry::unpause` require the caller to hold
  `ROLE_PAUSER`.
- `dispute::pause` and `dispute::unpause` do not use `ROLE_PAUSER`. They call
  `require_admin`, so only the admin can pause `dispute`. Each contract's pause
  check must be read from its own `lib.rs` before an operator relies on it.
- While paused, state-changing entrypoints call `require_not_paused` and return
  an error. Read-only functions are not blocked.
- Pause is the emergency control. It does not replace an upgrade. See
  [ADR 0002](../../../docs/adr/0002-soroban-contract-upgrade-strategy.md) for the
  48-hour timelock on critical contracts.

### Upgrade

Upgrades replace the WASM in place. The contract ID and storage are kept.

**Direct upgrade (`upgrade`).** Every contract that exposes `upgrade` requires
`ROLE_UPGRADER` for the caller, then calls
`env.deployer().update_current_contract_wasm(new_wasm_hash)`. This includes
`registry`, `escrow`, `market`, `dispute`, `reputation` and `insurance_pool`.
Each of these checks `ROLE_UPGRADER` in its own `upgrade` function. `market`
takes the caller address as `caller`, and `registry` reads the admin address from
storage.

**Timelocked upgrade (`registry` only).**

1. `propose_upgrade` requires `ROLE_UPGRADER` and the contract not paused. It
   stores the proposed hash and sets `upgrade_valid_after` to the current ledger
   plus `TIMELOCK_LEDGERS` (`34_560`, about 48 hours at 5 seconds per ledger).
2. `execute_upgrade()` takes no caller argument. It applies the proposal once the
   timelock has elapsed.
3. `cancel_upgrade(admin)` requires `ROLE_UPGRADER` and clears a pending proposal.
4. `get_pending_upgrade` reads the current proposal.

`registry` also exposes the direct `upgrade` function. Operators must use the
timelocked path for production changes, because the direct path skips the delay.

**Schema migration (`migrate`).** `registry`, `escrow` and `market` expose
`migrate(admin, expected_version)`. It requires `ROLE_ADMIN`. If the stored
schema version is not `expected_version`, it returns `WrongSchemaVersion`. Run it
right after an upgrade, as described in the
[contract upgrade guide](../../../docs/contract-upgrade-guide.md).

### Admin key rotation

- `set_admin(new_admin)` on `registry` and `market` requires the current admin to
  sign (`current_admin.require_auth()`), then writes the new admin to persistent
  storage. Rotate the admin key with this call, then verify the new key with a
  read.
- For other roles, rotate by calling `grant_role` for the new account, then
  `revoke_role` for the old one. Grant the new account before revoking the old
  one, so the contract always has at least one holder of the role.
- After rotation, confirm that the old key fails: call the guarded entrypoint
  with the old address and expect `MissingRole` or an auth failure.
