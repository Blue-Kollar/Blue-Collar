//! Business logic for the dispute contract — validation, state transitions,
//! and token movement. Storage access goes through `storage.rs`; entrypoints
//! in `lib.rs` are thin wrappers around these functions.

use bluecollar_types::{helpers, ContractError};
use soroban_sdk::{symbol_short, token, Address, Env, String, Symbol, Vec};

use bluecollar_types::events::{
    ArbitratorAdded, ArbitratorRemoved, ContractPaused, ContractUnpaused, DisputeDecided,
    DisputeEvidence, DisputeOpened, DisputeSettled, RoleGranted, RoleRevoked,
};

use crate::storage::{self, Dispute, DisputeOutcome, DisputeStatus};

// =============================================================================
// Init
// =============================================================================

pub fn initialize(env: &Env, admin: &Address) -> Result<(), ContractError> {
    if storage::has_admin(env) {
        return Err(ContractError::AlreadyInitialized);
    }
    storage::set_admin(env, admin);
    storage::set_paused(env, false);
    storage::set_arbitrators(env, &Vec::<Address>::new(env));
    // Bootstrap ROLE_ADMIN so role management works from day one (issue #2052).
    let mut admin_members: Vec<Address> = Vec::new(env);
    admin_members.push_back(admin.clone());
    storage::save_role_members(env, storage::ROLE_ADMIN_ID, &admin_members);
    env.events()
        .publish((symbol_short!("Init"),), admin.clone());
    Ok(())
}

// =============================================================================
// Access control helpers
// =============================================================================

pub fn require_admin(env: &Env, caller: &Address) -> Result<(), ContractError> {
    let admin = storage::get_admin(env)?;
    helpers::require_admin(caller, &admin)
}

pub fn require_role(env: &Env, role_id: u64, caller: &Address) -> Result<(), ContractError> {
    helpers::require_role(caller, &storage::load_role_members(env, role_id))
}

/// Standardized guarded-pattern check (issue #2052).
///
/// Holds when `caller` is a member of `role_id`. Contracts initialized before
/// role-based guards existed keep their stored admin as the sole privileged
/// caller until roles are granted, so upgrades do not lock out the incumbent
/// admin (see UPGRADE_MIGRATION.md).
pub fn require_role_or_admin(
    env: &Env,
    role_id: u64,
    caller: &Address,
) -> Result<(), ContractError> {
    if storage::load_role_members(env, role_id).is_empty() {
        require_admin(env, caller)
    } else {
        require_role(env, role_id, caller)
    }
}

pub fn require_not_paused(env: &Env) -> Result<(), ContractError> {
    helpers::require_not_paused(storage::is_paused(env))
}

// =============================================================================
// Role management
// =============================================================================

pub fn grant_role(
    env: &Env,
    caller: &Address,
    role: Symbol,
    account: Address,
) -> Result<(), ContractError> {
    require_role_or_admin(env, storage::ROLE_ADMIN_ID, caller)?;
    let id = storage::role_to_id(env, &role);
    let mut members = storage::load_role_members(env, id);
    if !members.iter().any(|m| m == account) {
        members.push_back(account.clone());
    }
    storage::save_role_members(env, id, &members);
    RoleGranted {
        role,
        admin: account,
    }
    .publish(env);
    Ok(())
}

pub fn revoke_role(
    env: &Env,
    caller: &Address,
    role: Symbol,
    account: Address,
) -> Result<(), ContractError> {
    require_role_or_admin(env, storage::ROLE_ADMIN_ID, caller)?;
    let id = storage::role_to_id(env, &role);
    let members = storage::load_role_members(env, id);
    let mut updated: Vec<Address> = Vec::new(env);
    for m in members.iter() {
        if m != account {
            updated.push_back(m);
        }
    }
    storage::save_role_members(env, id, &updated);
    RoleRevoked { role, account }.publish(env);
    Ok(())
}

pub fn has_role(env: &Env, role: Symbol, account: Address) -> bool {
    let id = storage::role_to_id(env, &role);
    storage::load_role_members(env, id)
        .iter()
        .any(|m| m == account)
}

// =============================================================================
// Pause / Unpause
// =============================================================================

pub fn pause(env: &Env, admin: &Address) -> Result<(), ContractError> {
    require_role_or_admin(env, storage::ROLE_PAUSER_ID, admin)?;
    storage::set_paused(env, true);
    ContractPaused { admin: admin.clone() }.publish(env);
    Ok(())
}

pub fn unpause(env: &Env, admin: &Address) -> Result<(), ContractError> {
    require_role_or_admin(env, storage::ROLE_PAUSER_ID, admin)?;
    storage::set_paused(env, false);
    ContractUnpaused { admin: admin.clone() }.publish(env);
    Ok(())
}

// =============================================================================
// Arbitrator management
// =============================================================================

pub fn add_arbitrator(
    env: &Env,
    admin: &Address,
    arbitrator: &Address,
) -> Result<(), ContractError> {
    require_admin(env, admin)?;
    let mut arbs = storage::get_arbitrators(env);
    if arbs.iter().all(|a| a != *arbitrator) {
        arbs.push_back(arbitrator.clone());
        storage::set_arbitrators(env, &arbs);
    }
    ArbitratorAdded {
        admin: admin.clone(),
        arbitrator: arbitrator.clone(),
    }
    .publish(env);
    Ok(())
}

pub fn remove_arbitrator(
    env: &Env,
    admin: &Address,
    arbitrator: &Address,
) -> Result<(), ContractError> {
    require_admin(env, admin)?;
    let arbs = storage::get_arbitrators(env);
    let mut updated: Vec<Address> = Vec::new(env);
    for a in arbs.iter() {
        if a != *arbitrator {
            updated.push_back(a);
        }
    }
    storage::set_arbitrators(env, &updated);
    ArbitratorRemoved {
        admin: admin.clone(),
        arbitrator: arbitrator.clone(),
    }
    .publish(env);
    Ok(())
}

// =============================================================================
// Dispute lifecycle — Step 1: Open
// =============================================================================

#[allow(deprecated)]
pub fn file_dispute(
    env: &Env,
    id: Symbol,
    disputer: Address,
    respondent: Address,
    token: Address,
    amount: i128,
    evidence_hash: String,
) -> Result<(), ContractError> {
    disputer.require_auth();
    require_not_paused(env)?;
    if amount <= 0 {
        return Err(ContractError::AmountMustBePositive);
    }
    if storage::has_dispute(env, &id) {
        return Err(ContractError::DisputeIdAlreadyExists);
    }

    let dispute = Dispute {
        id: id.clone(),
        disputer: disputer.clone(),
        respondent: respondent.clone(),
        token: token.clone(),
        amount,
        status: DisputeStatus::Open,
        outcome: DisputeOutcome::RefundDisputer, // placeholder until decided
        split_bps: 0,
        arbitrator: None,
        filed_at: env.ledger().timestamp(),
        settled_at: 0,
        disputer_evidence: Some(evidence_hash),
        respondent_evidence: None,
    };

    // Effects before interaction: persist and index the dispute *before*
    // calling out to the token contract. `token` is caller-supplied, so a
    // malicious implementation could otherwise re-enter `file_dispute` with
    // the same id while the duplicate-id check above hadn't been recorded
    // yet.
    storage::set_dispute(env, &id, &dispute);
    storage::push_dispute_id(env, &id);

    let client = token::Client::new(env, &token);
    client.transfer(&disputer, &env.current_contract_address(), &amount);

    DisputeOpened {
        id,
        disputer: disputer.clone(),
        respondent,
        amount,
    }
    .publish(env);
    Ok(())
}

// =============================================================================
// Dispute lifecycle — Step 2: Evidence
// =============================================================================

pub fn submit_evidence(
    env: &Env,
    dispute_id: Symbol,
    caller: Address,
    evidence_hash: String,
) -> Result<(), ContractError> {
    caller.require_auth();
    require_not_paused(env)?;

    let mut dispute =
        storage::get_dispute(env, &dispute_id).ok_or(ContractError::DisputeNotFound)?;

    if dispute.disputer != caller && dispute.respondent != caller {
        return Err(ContractError::NotAParty);
    }
    if dispute.status != DisputeStatus::Open && dispute.status != DisputeStatus::Evidence {
        return Err(ContractError::DisputeNotOpenOrInEvidence);
    }

    if dispute.disputer == caller {
        dispute.disputer_evidence = Some(evidence_hash);
    } else {
        dispute.respondent_evidence = Some(evidence_hash);
    }

    if dispute.status == DisputeStatus::Open {
        dispute.status = DisputeStatus::Evidence;
    }

    storage::set_dispute(env, &dispute_id, &dispute);

    DisputeEvidence {
        id: dispute_id,
        caller: caller.clone(),
    }
    .publish(env);
    Ok(())
}

// =============================================================================
// Dispute lifecycle — Step 3: Decision
// =============================================================================

#[allow(deprecated)]
pub fn decide(
    env: &Env,
    dispute_id: Symbol,
    arbitrator: Address,
    outcome: DisputeOutcome,
    split_bps: u32,
) -> Result<(), ContractError> {
    arbitrator.require_auth();
    require_not_paused(env)?;

    if !storage::get_arbitrators(env)
        .iter()
        .any(|a| a == arbitrator)
    {
        return Err(ContractError::NotAnArbitrator);
    }
    if let DisputeOutcome::Split = outcome {
        if split_bps > 10_000 {
            return Err(ContractError::SplitBpsOutOfRange);
        }
    }

    let mut dispute =
        storage::get_dispute(env, &dispute_id).ok_or(ContractError::DisputeNotFound)?;

    if dispute.status != DisputeStatus::Open && dispute.status != DisputeStatus::Evidence {
        return Err(ContractError::NotDecidable);
    }

    dispute.status = DisputeStatus::Decided;
    dispute.outcome = outcome;
    dispute.split_bps = split_bps;
    dispute.arbitrator = Some(arbitrator.clone());

    storage::set_dispute(env, &dispute_id, &dispute);

    DisputeDecided {
        id: dispute_id,
        arbitrator: arbitrator.clone(),
        outcome: outcome as u32,
        split_bps,
    }
    .publish(env);
    Ok(())
}

// =============================================================================
// Dispute lifecycle — Step 4: Settle
//
// Split into three independently-testable internal units (#1435):
//   `validate_evidence` — guards only (no writes),
//   `tally_votes`       — pure payout arithmetic (no transfers),
//   `execute_payout`    — token transfers only (no state writes),
// with `settle` as the thin Checks → Effects → Interactions orchestrator.
// =============================================================================

/// Guards for settlement: contract not paused, dispute exists, and the
/// arbitrator's decision has been recorded. Read-only — performs no writes.
/// Returns the loaded dispute so the caller can commit effects next.
pub fn validate_evidence(env: &Env, dispute_id: &Symbol) -> Result<Dispute, ContractError> {
    require_not_paused(env)?;
    let dispute = storage::get_dispute(env, dispute_id).ok_or(ContractError::DisputeNotFound)?;
    if dispute.status != DisputeStatus::Decided {
        return Err(ContractError::NotDecidedYet);
    }
    Ok(dispute)
}

/// Translate the recorded decision into exact per-party payout amounts.
///
/// Returns `(disputer_share, respondent_share)`. The two shares always sum to
/// `dispute.amount` exactly — the remainder of the floor division goes to the
/// disputer, so no dust is lost. Pure: no storage access, no token movement.
pub fn tally_votes(dispute: &Dispute) -> Result<(i128, i128), ContractError> {
    match dispute.outcome {
        DisputeOutcome::RefundDisputer => Ok((dispute.amount, 0)),
        DisputeOutcome::ReleaseRespondent => Ok((0, dispute.amount)),
        DisputeOutcome::Split => {
            if dispute.split_bps > 10_000 {
                return Err(ContractError::SplitBpsOutOfRange);
            }
            let respondent_share = dispute
                .amount
                .checked_mul(i128::from(dispute.split_bps))
                .and_then(|v| v.checked_div(10_000))
                .ok_or(ContractError::SplitBpsOutOfRange)?;
            let disputer_share = dispute.amount - respondent_share;
            Ok((disputer_share, respondent_share))
        }
    }
}

/// Move each party's share out of the contract. Zero shares are skipped.
/// Interactions only — performs no state writes.
pub fn execute_payout(env: &Env, dispute: &Dispute, disputer_share: i128, respondent_share: i128) {
    let contract = env.current_contract_address();
    let client = token::Client::new(env, &dispute.token);
    if respondent_share > 0 {
        client.transfer(&contract, &dispute.respondent, &respondent_share);
    }
    if disputer_share > 0 {
        client.transfer(&contract, &dispute.disputer, &disputer_share);
    }
}

#[allow(deprecated)]
pub fn settle(env: &Env, dispute_id: Symbol) -> Result<(), ContractError> {
    // --- Checks ---
    let mut dispute = validate_evidence(env, &dispute_id)?;

    // --- Effects ---
    // Effects before interaction: commit `Settled` *before* moving tokens.
    // `dispute.token` is the caller-supplied token from `file_dispute`, so a
    // malicious token contract's `transfer` could otherwise re-enter
    // `settle` while status was still `Decided` and drain the locked amount
    // more than once.
    dispute.status = DisputeStatus::Settled;
    dispute.settled_at = env.ledger().timestamp();
    storage::set_dispute(env, &dispute_id, &dispute);

    // --- Interactions ---
    // `tally_votes` is pure arithmetic; it runs after the state commit and
    // before the token calls so `execute_payout` only ever sees exact shares.
    let (disputer_share, respondent_share) = tally_votes(&dispute)?;
    execute_payout(env, &dispute, disputer_share, respondent_share);

    DisputeSettled {
        id: dispute_id,
        outcome: dispute.outcome as u32,
        amount: dispute.amount,
    }
    .publish(env);
    Ok(())
}

// =============================================================================
// Upgrade
// =============================================================================

pub fn upgrade(
    env: &Env,
    admin: &Address,
    new_wasm_hash: soroban_sdk::BytesN<32>,
) -> Result<(), ContractError> {
    require_role_or_admin(env, storage::ROLE_UPGRADER_ID, admin)?;
    env.deployer().update_current_contract_wasm(new_wasm_hash);
    Ok(())
}
