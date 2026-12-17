//! Tests for the escrow contract (issue #1020).
//! Verifies that the public interface is stable after the modular refactor.

#![cfg(test)]
extern crate std;

use super::*;
use bluecollar_shared::test_fixtures::{
    deploy_token_and_mint, set_time, setup_env as shared_setup_env, DEFAULT_FUND_AMOUNT,
};
use soroban_sdk::{
    testutils::Address as _,
    token::{Client as TokenClient},
    Address, BytesN, Env, Symbol,
};

// ---------------------------------------------------------------------------
// Helpers (built on shared fixtures to avoid duplicated boilerplate)
// ---------------------------------------------------------------------------

fn setup_env() -> (Env, Address, Address, Address, Address, Address) {
    let env = shared_setup_env();
    let admin = Address::generate(&env);
    let depositor = Address::generate(&env);
    let beneficiary = Address::generate(&env);
    let token = deploy_token_and_mint(&env, &admin, &depositor, DEFAULT_FUND_AMOUNT);
    let contract_id = env.register_contract(None, EscrowContract);
    (env, admin, depositor, beneficiary, token, contract_id)
}

fn deploy_and_init<'a>(
    env: &'a Env,
    admin: &'a Address,
    contract_id: &'a Address,
) -> EscrowContractClient<'a> {
    let client = EscrowContractClient::new(env, contract_id);
    client.initialize(admin);
    client.grant_role(admin, &Symbol::new(env, logic::ROLE_PAUSER), admin);
    client.grant_role(admin, &Symbol::new(env, logic::ROLE_ARBITRATOR), admin);
    client
}

// ---------------------------------------------------------------------------
// initialize
// ---------------------------------------------------------------------------

#[test]
fn test_initialize_sets_admin() {
    let (env, admin, _, _, _, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    assert_eq!(client.get_admin(), admin);
    assert!(!client.is_paused());
}

#[test]
fn test_initialize_twice_panics() {
    let (env, admin, _, _, _, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    assert_eq!(
        client.try_initialize(&admin),
        Err(Ok(ContractError::AlreadyInitialized))
    );
}

// ---------------------------------------------------------------------------
// create_escrow
// ---------------------------------------------------------------------------

#[test]
fn test_create_escrow_success() {
    let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    set_time(&env, 1_000);

    let id = Symbol::new(&env, "esc1");
    client.create_escrow(&depositor, &beneficiary, &token, &id, &10_000, &5_000);

    let token_client = TokenClient::new(&env, &token);
    assert_eq!(token_client.balance(&contract_id), 10_000);

    let record = client.get_escrow(&id);
    assert_eq!(record.amount, 10_000);
    assert_eq!(record.state, storage::EscrowState::Active);
}

#[test]
fn test_create_escrow_zero_amount_panics() {
    let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    set_time(&env, 1_000);
    assert_eq!(
        client.try_create_escrow(
            &depositor,
            &beneficiary,
            &token,
            &Symbol::new(&env, "e1"),
            &0,
            &5_000,
        ),
        Err(Ok(ContractError::AmountMustBePositive))
    );
}

#[test]
fn test_create_escrow_past_expiry_panics() {
    let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    set_time(&env, 5_000);
    assert_eq!(
        client.try_create_escrow(
            &depositor,
            &beneficiary,
            &token,
            &Symbol::new(&env, "e1"),
            &1_000,
            &1_000, // expiry in the past
        ),
        Err(Ok(ContractError::ExpiryMustBeInFuture))
    );
}

#[test]
fn test_create_escrow_duplicate_panics() {
    let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    set_time(&env, 1_000);
    let id = Symbol::new(&env, "esc1");
    client.create_escrow(&depositor, &beneficiary, &token, &id, &1_000, &9_000);
    assert_eq!(
        client.try_create_escrow(&depositor, &beneficiary, &token, &id, &1_000, &9_000),
        Err(Ok(ContractError::EscrowAlreadyExists))
    );
}

// ---------------------------------------------------------------------------
// release_escrow
// ---------------------------------------------------------------------------

#[test]
fn test_release_escrow_by_depositor() {
    let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    set_time(&env, 1_000);

    let id = Symbol::new(&env, "esc1");
    client.create_escrow(&depositor, &beneficiary, &token, &id, &5_000, &9_000);
    client.release_escrow(&depositor, &id);

    let token_client = TokenClient::new(&env, &token);
    assert_eq!(token_client.balance(&beneficiary), 5_000);
    assert_eq!(client.get_escrow(&id).state, storage::EscrowState::Released);
}

#[test]
fn test_release_escrow_by_admin() {
    let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    set_time(&env, 1_000);

    let id = Symbol::new(&env, "esc1");
    client.create_escrow(&depositor, &beneficiary, &token, &id, &5_000, &9_000);
    client.release_escrow(&admin, &id);

    assert_eq!(client.get_escrow(&id).state, storage::EscrowState::Released);
}

#[test]
fn test_release_escrow_by_stranger_panics() {
    let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    set_time(&env, 1_000);

    let stranger = Address::generate(&env);
    let id = Symbol::new(&env, "esc1");
    client.create_escrow(&depositor, &beneficiary, &token, &id, &5_000, &9_000);
    assert_eq!(
        client.try_release_escrow(&stranger, &id),
        Err(Ok(ContractError::NotAuthorized))
    );
}

#[test]
fn test_release_escrow_already_released_panics() {
    let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    set_time(&env, 1_000);

    let id = Symbol::new(&env, "esc1");
    client.create_escrow(&depositor, &beneficiary, &token, &id, &5_000, &9_000);
    client.release_escrow(&depositor, &id);
    assert_eq!(
        client.try_release_escrow(&depositor, &id),
        Err(Ok(ContractError::EscrowNotActive))
    );
}

// ---------------------------------------------------------------------------
// cancel_escrow
// ---------------------------------------------------------------------------

#[test]
fn test_cancel_escrow_by_admin_before_expiry() {
    let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    set_time(&env, 1_000);

    let id = Symbol::new(&env, "esc1");
    client.create_escrow(&depositor, &beneficiary, &token, &id, &3_000, &9_000);

    let token_client = TokenClient::new(&env, &token);
    let before = token_client.balance(&depositor);
    client.cancel_escrow(&admin, &id);
    assert_eq!(token_client.balance(&depositor), before + 3_000);
    assert_eq!(
        client.get_escrow(&id).state,
        storage::EscrowState::Cancelled
    );
}

#[test]
fn test_cancel_escrow_by_depositor_after_expiry() {
    let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    set_time(&env, 1_000);

    let id = Symbol::new(&env, "esc1");
    client.create_escrow(&depositor, &beneficiary, &token, &id, &3_000, &2_000);

    // Advance past expiry
    set_time(&env, 3_000);
    client.cancel_escrow(&depositor, &id);
    assert_eq!(
        client.get_escrow(&id).state,
        storage::EscrowState::Cancelled
    );
}

#[test]
fn test_cancel_escrow_by_depositor_before_expiry_panics() {
    let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    set_time(&env, 1_000);

    let id = Symbol::new(&env, "esc1");
    client.create_escrow(&depositor, &beneficiary, &token, &id, &3_000, &9_000);
    assert_eq!(
        client.try_cancel_escrow(&depositor, &id),
        Err(Ok(ContractError::NotAuthorized))
    );
}

// ---------------------------------------------------------------------------
// dispute_escrow
// ---------------------------------------------------------------------------

#[test]
fn test_dispute_by_depositor() {
    let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    set_time(&env, 1_000);

    let id = Symbol::new(&env, "esc1");
    client.create_escrow(&depositor, &beneficiary, &token, &id, &5_000, &9_000);
    client.dispute_escrow(&depositor, &id);
    assert_eq!(client.get_escrow(&id).state, storage::EscrowState::Disputed);
}

#[test]
fn test_dispute_by_beneficiary() {
    let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    set_time(&env, 1_000);

    let id = Symbol::new(&env, "esc1");
    client.create_escrow(&depositor, &beneficiary, &token, &id, &5_000, &9_000);
    client.dispute_escrow(&beneficiary, &id);
    assert_eq!(client.get_escrow(&id).state, storage::EscrowState::Disputed);
}

#[test]
fn test_dispute_by_stranger_panics() {
    let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    set_time(&env, 1_000);

    let stranger = Address::generate(&env);
    let id = Symbol::new(&env, "esc1");
    client.create_escrow(&depositor, &beneficiary, &token, &id, &5_000, &9_000);
    assert_eq!(
        client.try_dispute_escrow(&stranger, &id),
        Err(Ok(ContractError::NotAParty))
    );
}

// ---------------------------------------------------------------------------
// resolve_dispute
// ---------------------------------------------------------------------------

#[test]
fn test_resolve_dispute_release_to_beneficiary() {
    let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    set_time(&env, 1_000);

    let id = Symbol::new(&env, "esc1");
    client.create_escrow(&depositor, &beneficiary, &token, &id, &6_000, &9_000);
    client.dispute_escrow(&depositor, &id);
    client.resolve_dispute(&admin, &id, &true);

    let token_client = TokenClient::new(&env, &token);
    assert_eq!(token_client.balance(&beneficiary), 6_000);
    assert_eq!(client.get_escrow(&id).state, storage::EscrowState::Released);
}

#[test]
fn test_resolve_dispute_refund_to_depositor() {
    let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    set_time(&env, 1_000);

    let id = Symbol::new(&env, "esc1");
    client.create_escrow(&depositor, &beneficiary, &token, &id, &6_000, &9_000);
    client.dispute_escrow(&depositor, &id);

    let token_client = TokenClient::new(&env, &token);
    let before = token_client.balance(&depositor);
    client.resolve_dispute(&admin, &id, &false);

    assert_eq!(token_client.balance(&depositor), before + 6_000);
    assert_eq!(
        client.get_escrow(&id).state,
        storage::EscrowState::Cancelled
    );
}

#[test]
fn test_resolve_dispute_unauthorized_panics() {
    let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    set_time(&env, 1_000);

    let stranger = Address::generate(&env);
    let id = Symbol::new(&env, "esc1");
    client.create_escrow(&depositor, &beneficiary, &token, &id, &5_000, &9_000);
    client.dispute_escrow(&depositor, &id);
    assert_eq!(
        client.try_resolve_dispute(&stranger, &id, &true),
        Err(Ok(ContractError::MissingRole))
    );
}

#[test]
fn test_resolve_non_disputed_panics() {
    let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    set_time(&env, 1_000);

    let id = Symbol::new(&env, "esc1");
    client.create_escrow(&depositor, &beneficiary, &token, &id, &5_000, &9_000);
    // Not disputed yet — must fail
    assert_eq!(
        client.try_resolve_dispute(&admin, &id, &true),
        Err(Ok(ContractError::EscrowNotDisputed))
    );
}

#[test]
fn test_resolve_dispute_while_paused_panics() {
    // Regression test: every other fund-moving entry point (create/release/
    // cancel/dispute) checks require_not_paused, but resolve_dispute did
    // not — an emergency pause could be bypassed by an arbitrator still
    // moving escrowed funds via dispute resolution.
    let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    set_time(&env, 1_000);

    let id = Symbol::new(&env, "esc1");
    client.create_escrow(&depositor, &beneficiary, &token, &id, &5_000, &9_000);
    client.dispute_escrow(&depositor, &id);

    client.pause(&admin);
    assert_eq!(
        client.try_resolve_dispute(&admin, &id, &true),
        Err(Ok(ContractError::ContractIsPaused))
    );
}

// ---------------------------------------------------------------------------
// list_escrows
// ---------------------------------------------------------------------------

#[test]
fn test_list_escrows() {
    let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    set_time(&env, 1_000);

    client.create_escrow(
        &depositor,
        &beneficiary,
        &token,
        &Symbol::new(&env, "e1"),
        &1_000,
        &9_000,
    );
    client.create_escrow(
        &depositor,
        &beneficiary,
        &token,
        &Symbol::new(&env, "e2"),
        &2_000,
        &9_000,
    );

    assert_eq!(client.list_escrows().len(), 2);
}

// ---------------------------------------------------------------------------
// pause / unpause
// ---------------------------------------------------------------------------

#[test]
fn test_create_while_paused_panics() {
    let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    set_time(&env, 1_000);

    client.pause(&admin);
    assert_eq!(
        client.try_create_escrow(
            &depositor,
            &beneficiary,
            &token,
            &Symbol::new(&env, "e1"),
            &1_000,
            &9_000,
        ),
        Err(Ok(ContractError::ContractIsPaused))
    );
}

#[test]
fn test_unpause_resumes_operations() {
    let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    set_time(&env, 1_000);

    client.pause(&admin);
    client.unpause(&admin);
    assert!(!client.is_paused());

    client.create_escrow(
        &depositor,
        &beneficiary,
        &token,
        &Symbol::new(&env, "e1"),
        &1_000,
        &9_000,
    );
    assert_eq!(client.list_escrows().len(), 1);
}

// ---------------------------------------------------------------------------
// extend_escrow_ttl (permissionless)
// ---------------------------------------------------------------------------

#[test]
fn test_extend_escrow_ttl_noop_when_missing() {
    let (env, admin, _, _, _, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    // Should not panic — just a no-op
    client.extend_escrow_ttl(&Symbol::new(&env, "ghost"));
}

// ---------------------------------------------------------------------------
// State machine invalid transition tests (#1251)
// ---------------------------------------------------------------------------

// Helper: create a standard escrow and return its id.
fn make_escrow(
    env: &Env,
    client: &EscrowContractClient,
    depositor: &Address,
    beneficiary: &Address,
    token: &Address,
    name: &str,
) -> Symbol {
    let id = Symbol::new(env, name);
    client.create_escrow(depositor, beneficiary, token, &id, &5_000, &9_000);
    id
}

// --- release on non-Active states ---

#[test]
fn test_release_released_escrow_panics() {
    let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    set_time(&env, 1_000);

    let id = make_escrow(&env, &client, &depositor, &beneficiary, &token, "e1");
    // Put escrow into Released state
    client.release_escrow(&depositor, &id);

    // Attempting to release an already-Released escrow must fail
    assert_eq!(
        client.try_release_escrow(&depositor, &id),
        Err(Ok(ContractError::EscrowNotActive))
    );
}

#[test]
fn test_release_cancelled_escrow_panics() {
    let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    set_time(&env, 1_000);

    let id = make_escrow(&env, &client, &depositor, &beneficiary, &token, "e1");
    // Put escrow into Cancelled state (admin cancels)
    client.cancel_escrow(&admin, &id);

    // Attempting to release a Cancelled escrow must fail
    assert_eq!(
        client.try_release_escrow(&depositor, &id),
        Err(Ok(ContractError::EscrowNotActive))
    );
}

#[test]
fn test_release_disputed_escrow_panics() {
    let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    set_time(&env, 1_000);

    let id = make_escrow(&env, &client, &depositor, &beneficiary, &token, "e1");
    // Put escrow into Disputed state
    client.dispute_escrow(&depositor, &id);

    // Attempting to release a Disputed escrow must fail
    assert_eq!(
        client.try_release_escrow(&depositor, &id),
        Err(Ok(ContractError::EscrowNotActive))
    );
}

// --- cancel on non-Active states ---

#[test]
fn test_cancel_released_escrow_panics() {
    let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    set_time(&env, 1_000);

    let id = make_escrow(&env, &client, &depositor, &beneficiary, &token, "e1");
    client.release_escrow(&depositor, &id);

    // Attempting to cancel a Released escrow must fail
    assert_eq!(
        client.try_cancel_escrow(&admin, &id),
        Err(Ok(ContractError::EscrowNotActive))
    );
}

#[test]
fn test_cancel_cancelled_escrow_panics() {
    let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    set_time(&env, 1_000);

    let id = make_escrow(&env, &client, &depositor, &beneficiary, &token, "e1");
    client.cancel_escrow(&admin, &id);

    // Attempting to cancel an already-Cancelled escrow must fail
    assert_eq!(
        client.try_cancel_escrow(&admin, &id),
        Err(Ok(ContractError::EscrowNotActive))
    );
}

#[test]
fn test_cancel_disputed_escrow_panics() {
    let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    set_time(&env, 1_000);

    let id = make_escrow(&env, &client, &depositor, &beneficiary, &token, "e1");
    client.dispute_escrow(&depositor, &id);

    // Attempting to cancel a Disputed escrow must fail (must go through resolve)
    assert_eq!(
        client.try_cancel_escrow(&admin, &id),
        Err(Ok(ContractError::EscrowNotActive))
    );
}

// --- dispute on non-Active states ---

#[test]
fn test_dispute_released_escrow_panics() {
    let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    set_time(&env, 1_000);

    let id = make_escrow(&env, &client, &depositor, &beneficiary, &token, "e1");
    client.release_escrow(&depositor, &id);

    // Attempting to dispute a Released escrow must fail
    assert_eq!(
        client.try_dispute_escrow(&depositor, &id),
        Err(Ok(ContractError::EscrowNotActive))
    );
}

#[test]
fn test_dispute_cancelled_escrow_panics() {
    let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    set_time(&env, 1_000);

    let id = make_escrow(&env, &client, &depositor, &beneficiary, &token, "e1");
    client.cancel_escrow(&admin, &id);

    // Attempting to dispute a Cancelled escrow must fail
    assert_eq!(
        client.try_dispute_escrow(&depositor, &id),
        Err(Ok(ContractError::EscrowNotActive))
    );
}

#[test]
fn test_dispute_already_disputed_escrow_panics() {
    let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    set_time(&env, 1_000);

    let id = make_escrow(&env, &client, &depositor, &beneficiary, &token, "e1");
    client.dispute_escrow(&depositor, &id);

    // Attempting to dispute an already-Disputed escrow must fail
    assert_eq!(
        client.try_dispute_escrow(&beneficiary, &id),
        Err(Ok(ContractError::EscrowNotActive))
    );
}

// --- resolve on non-Disputed states ---

#[test]
fn test_resolve_active_escrow_panics() {
    let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    set_time(&env, 1_000);

    let id = make_escrow(&env, &client, &depositor, &beneficiary, &token, "e1");
    // Escrow is Active, not Disputed — resolve must fail
    assert_eq!(
        client.try_resolve_dispute(&admin, &id, &true),
        Err(Ok(ContractError::EscrowNotDisputed))
    );
}

#[test]
fn test_resolve_released_escrow_panics() {
    let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    set_time(&env, 1_000);

    let id = make_escrow(&env, &client, &depositor, &beneficiary, &token, "e1");
    client.release_escrow(&depositor, &id);

    // Attempting to resolve a Released escrow must fail
    assert_eq!(
        client.try_resolve_dispute(&admin, &id, &true),
        Err(Ok(ContractError::EscrowNotDisputed))
    );
}

#[test]
fn test_resolve_cancelled_escrow_panics() {
    let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    set_time(&env, 1_000);

    let id = make_escrow(&env, &client, &depositor, &beneficiary, &token, "e1");
    client.cancel_escrow(&admin, &id);

    // Attempting to resolve a Cancelled escrow must fail
    assert_eq!(
        client.try_resolve_dispute(&admin, &id, &false),
        Err(Ok(ContractError::EscrowNotDisputed))
    );
}

// ---------------------------------------------------------------------------
// Negative tests for terminal states reached through dispute resolution (#1594)
// ---------------------------------------------------------------------------

/// Move an escrow into `Disputed` and then resolve it, leaving a terminal state.
fn dispute_and_resolve(
    client: &EscrowContractClient,
    admin: &Address,
    depositor: &Address,
    id: &Symbol,
    release_to_beneficiary: bool,
) {
    client.dispute_escrow(depositor, id);
    client.resolve_dispute(admin, id, &release_to_beneficiary);
}

#[test]
fn test_resolve_already_resolved_escrow_panics() {
    let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    set_time(&env, 1_000);

    let id = make_escrow(&env, &client, &depositor, &beneficiary, &token, "e1");
    dispute_and_resolve(&client, &admin, &depositor, &id, true);

    // Second resolution of a Released escrow must not re-run the transfer
    assert_eq!(
        client.try_resolve_dispute(&admin, &id, &false),
        Err(Ok(ContractError::EscrowNotDisputed))
    );
}

#[test]
fn test_release_after_dispute_refund_panics() {
    let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    set_time(&env, 1_000);

    let id = make_escrow(&env, &client, &depositor, &beneficiary, &token, "e1");
    dispute_and_resolve(&client, &admin, &depositor, &id, false);

    // Refunded to the depositor, so releasing to the beneficiary must fail
    assert_eq!(
        client.try_release_escrow(&depositor, &id),
        Err(Ok(ContractError::EscrowNotActive))
    );
}

#[test]
fn test_cancel_after_dispute_release_panics() {
    let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    set_time(&env, 1_000);

    let id = make_escrow(&env, &client, &depositor, &beneficiary, &token, "e1");
    dispute_and_resolve(&client, &admin, &depositor, &id, true);

    // Paid out to the beneficiary, so the admin may not refund it
    assert_eq!(
        client.try_cancel_escrow(&admin, &id),
        Err(Ok(ContractError::EscrowNotActive))
    );
}

#[test]
fn test_dispute_after_dispute_resolved_panics() {
    let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    set_time(&env, 1_000);

    let id = make_escrow(&env, &client, &depositor, &beneficiary, &token, "e1");
    dispute_and_resolve(&client, &admin, &depositor, &id, false);

    assert_eq!(
        client.try_dispute_escrow(&beneficiary, &id),
        Err(Ok(ContractError::EscrowNotActive))
    );
}

#[test]
fn test_invalid_transitions_move_no_funds_from_released() {
    let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    set_time(&env, 1_000);
    let token_client = TokenClient::new(&env, &token);

    let id = make_escrow(&env, &client, &depositor, &beneficiary, &token, "e1");
    client.release_escrow(&depositor, &id);

    let contract_before = token_client.balance(&contract_id);
    let depositor_before = token_client.balance(&depositor);
    let beneficiary_before = token_client.balance(&beneficiary);

    assert_eq!(
        client.try_release_escrow(&depositor, &id),
        Err(Ok(ContractError::EscrowNotActive))
    );
    assert_eq!(
        client.try_cancel_escrow(&admin, &id),
        Err(Ok(ContractError::EscrowNotActive))
    );
    assert_eq!(
        client.try_dispute_escrow(&depositor, &id),
        Err(Ok(ContractError::EscrowNotActive))
    );
    assert_eq!(
        client.try_resolve_dispute(&admin, &id, &true),
        Err(Ok(ContractError::EscrowNotDisputed))
    );

    assert_eq!(token_client.balance(&contract_id), contract_before);
    assert_eq!(token_client.balance(&depositor), depositor_before);
    assert_eq!(token_client.balance(&beneficiary), beneficiary_before);
    assert_eq!(client.get_escrow(&id).state, EscrowState::Released);
}

#[test]
fn test_invalid_transitions_move_no_funds_from_cancelled() {
    let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    set_time(&env, 1_000);
    let token_client = TokenClient::new(&env, &token);

    let id = make_escrow(&env, &client, &depositor, &beneficiary, &token, "e1");
    client.cancel_escrow(&admin, &id);

    let contract_before = token_client.balance(&contract_id);
    let depositor_before = token_client.balance(&depositor);
    let beneficiary_before = token_client.balance(&beneficiary);

    assert_eq!(
        client.try_release_escrow(&depositor, &id),
        Err(Ok(ContractError::EscrowNotActive))
    );
    assert_eq!(
        client.try_cancel_escrow(&admin, &id),
        Err(Ok(ContractError::EscrowNotActive))
    );
    assert_eq!(
        client.try_dispute_escrow(&beneficiary, &id),
        Err(Ok(ContractError::EscrowNotActive))
    );
    assert_eq!(
        client.try_resolve_dispute(&admin, &id, &false),
        Err(Ok(ContractError::EscrowNotDisputed))
    );

    assert_eq!(token_client.balance(&contract_id), contract_before);
    assert_eq!(token_client.balance(&depositor), depositor_before);
    assert_eq!(token_client.balance(&beneficiary), beneficiary_before);
    assert_eq!(client.get_escrow(&id).state, EscrowState::Cancelled);
}

// ---------------------------------------------------------------------------
// Upgrade and migration tests (#1253)
// ---------------------------------------------------------------------------

#[test]
fn test_fresh_deploy_schema_version_is_one() {
    let (env, admin, _, _, _, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    assert_eq!(client.get_schema_version(), 1);
}

#[test]
fn test_migrate_advances_schema_version() {
    let (env, admin, _, _, _, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    assert_eq!(client.get_schema_version(), 1);
    client.migrate(&admin, &1u32);
    assert_eq!(client.get_schema_version(), 2);
}

#[test]
fn test_migrate_wrong_version_panics() {
    let (env, admin, _, _, _, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    // Schema is at v1; passing v2 must fail
    assert_eq!(
        client.try_migrate(&admin, &2u32),
        Err(Ok(ContractError::WrongSchemaVersion))
    );
}

#[test]
fn test_migrate_requires_admin() {
    let (env, admin, _, _, _, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    let stranger = Address::generate(&env);
    assert_eq!(
        client.try_migrate(&stranger, &1u32),
        Err(Ok(ContractError::MissingRole))
    );
}

#[test]
fn test_migrate_preserves_escrow_state() {
    let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    set_time(&env, 1_000);

    // Create an escrow before migrating
    let id = Symbol::new(&env, "esc_mig");
    client.create_escrow(&depositor, &beneficiary, &token, &id, &7_500, &9_000);
    let before = client.get_escrow(&id);

    // Run migration
    client.migrate(&admin, &1u32);

    // State must be unchanged
    let after = client.get_escrow(&id);
    assert_eq!(after.amount, before.amount);
    assert_eq!(after.depositor, before.depositor);
    assert_eq!(after.beneficiary, before.beneficiary);
    assert_eq!(after.state, before.state);
    assert_eq!(after.expiry, before.expiry);
    // Schema version advanced
    assert_eq!(client.get_schema_version(), 2);
}

#[test]
fn test_upgrade_requires_upgrader_role() {
    let (env, admin, _, _, _, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    let stranger = Address::generate(&env);
    let dummy_hash = BytesN::from_array(&env, &[1u8; 32]);
    assert_eq!(
        client.try_upgrade(&stranger, &dummy_hash),
        Err(Ok(ContractError::MissingRole))
    );
}

// ---------------------------------------------------------------------------
// Ordering: state must not advance when the token transfer fails mid-flow
// (issue #1352 — Interactions must precede Effects for token transfers).
// ---------------------------------------------------------------------------

/// Simulate a transfer failure by corrupting the stored escrow so the
/// recorded `amount` exceeds what the contract actually holds, then assert
/// that `release_escrow` panics (the transfer fails) *and* that the escrow
/// record left in storage is untouched — proving the state write never ran.
#[test]
fn test_release_state_unchanged_when_transfer_fails() {
    let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    set_time(&env, 1_000);

    let id = Symbol::new(&env, "esc_fail");
    client.create_escrow(&depositor, &beneficiary, &token, &id, &5_000, &9_000);
    let before = client.get_escrow(&id);
    assert_eq!(before.state, EscrowState::Active);

    // Corrupt the persisted amount so it exceeds the contract's real token
    // balance (only 5_000 was ever transferred in). This forces the token
    // client's `transfer` call inside `do_release` to fail mid-flow, without
    // needing a mock/malicious token implementation.
    env.as_contract(&contract_id, || {
        let mut record = storage::load_escrow(&env, &id).unwrap();
        record.amount = 1_000_000;
        storage::save_escrow(&env, &record);
    });

    let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        client.release_escrow(&depositor, &id);
    }));
    assert!(
        result.is_err(),
        "release_escrow should panic when the underlying transfer fails"
    );

    // Because the transfer (Interaction) runs before the state write
    // (Effect), the failed transfer must leave the escrow exactly as it was
    // corrupted to (i.e. no state advance to `Released` occurred).
    let after = client.get_escrow(&id);
    assert_eq!(after.state, EscrowState::Active);
    assert_eq!(after.amount, 1_000_000);
}

/// Same guarantee for `cancel_escrow`.
#[test]
fn test_cancel_state_unchanged_when_transfer_fails() {
    let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    set_time(&env, 1_000);

    let id = Symbol::new(&env, "esc_fail_cancel");
    client.create_escrow(&depositor, &beneficiary, &token, &id, &5_000, &9_000);

    env.as_contract(&contract_id, || {
        let mut record = storage::load_escrow(&env, &id).unwrap();
        record.amount = 1_000_000;
        storage::save_escrow(&env, &record);
    });

    let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        client.cancel_escrow(&admin, &id);
    }));
    assert!(result.is_err());

    let after = client.get_escrow(&id);
    assert_eq!(after.state, EscrowState::Active);
}

// ---------------------------------------------------------------------------
// Gas / resource budget assertions (issue #1447)
// ---------------------------------------------------------------------------

/// Resource budgets for the escrow contract's hottest entrypoints.
///
/// # Rationale
///
/// Stellar Mainnet enforces `InvocationResourceLimits::mainnet()` per
/// invocation: 600M instructions, 50 write entries, 100 disk-read entries.
/// The budgets below are deliberately set far below those hard limits so a
/// regression that consumes even 5-10% of a mainnet block's budget fails
/// this suite immediately rather than at mainnet-deployment time.
///
/// | Entrypoint      | Instructions | Write entries | Why this entrypoint |
/// |-----------------|--------------|---------------|----------------------|
/// | `create_escrow` | 20_000_000   | 12            | Called on every job funding; does a token transfer + escrow record + list append + events. |
/// | `release_escrow`| 15_000_000   | 8             | Called on every completed job; token transfer + state transition + events. |
/// | `resolve_dispute`| 15_000_000  | 8             | Arbitrated payout path; token transfer + state transition + events. |
///
/// Budgets were derived by measuring current native-test consumption and
/// rounding up ~4x to tolerate Soroban WASM-vs-native underestimation (the
/// SDK documents that native CPU counts are underestimates relative to
/// WASM) while still catching order-of-magnitude regressions.
///
/// Failures here are hard failures: a budget overrun means a future change
/// has silently pushed a hot entrypoint toward practical resource limits.
mod gas_budgets {
    use super::*;

    /// Observed actual: ~296k instructions / 5 writes.
    /// Budget: ~5x headroom on instructions (mainnet limit 600M — 0.25%),
    /// 2x on writes (mainnet limit 50 — 10%).
    const CREATE_ESCROW_MAX_INSTRUCTIONS: i64 = 1_500_000;
    const CREATE_ESCROW_MAX_WRITES: u32 = 10;

    /// Observed actual: ~298k instructions / 4 writes.
    /// Budget: ~5x headroom on instructions (0.25% of mainnet limit), 2x on
    /// writes (mainnet limit 50 — 8%).
    const RELEASE_ESCROW_MAX_INSTRUCTIONS: i64 = 1_500_000;
    const RELEASE_ESCROW_MAX_WRITES: u32 = 8;

    /// Observed actual: ~292k instructions / 4 writes.
    /// Budget: ~5x headroom on instructions (0.25% of mainnet limit), 2x on
    /// writes (mainnet limit 50 — 8%).
    const RESOLVE_DISPUTE_MAX_INSTRUCTIONS: i64 = 1_500_000;
    const RESOLVE_DISPUTE_MAX_WRITES: u32 = 8;

    /// Assert the last top-level invocation stayed inside both budgets.
    ///
    /// `env.cost_estimate().resources()` meters only the *last* top-level
    /// contract invocation, so callers must invoke exactly one measured
    /// entrypoint between setup and this assertion.
    fn assert_within_budget(env: &Env, label: &str, max_instructions: i64, max_writes: u32) {
        let res = env.cost_estimate().resources();
        std::println!(
            "{label} actual: instructions={} writes={}",
            res.instructions,
            res.write_entries
        );
        assert!(
            res.instructions <= max_instructions,
            "{label} exceeded its CPU-instruction budget: \
             {actual} instructions > {budget} instructions budget. \
             A hot entrypoint has grown past its agreed resource budget \
             (issue #1447). Recompute and document a new budget before \
             merging.",
            label = label,
            actual = res.instructions,
            budget = max_instructions,
        );
        assert!(
            res.write_entries <= max_writes,
            "{label} exceeded its ledger-write budget: \
             {actual} writes > {budget} writes budget. \
             A hot entrypoint has grown past its agreed resource budget \
             (issue #1447). Recompute and document a new budget before \
             merging.",
            label = label,
            actual = res.write_entries,
            budget = max_writes,
        );
    }

    #[test]
    fn create_escrow_stays_within_resource_budget() {
        let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
        let client = deploy_and_init(&env, &admin, &contract_id);
        set_time(&env, 1_000);

        // Setup has already run several invocations; the next call is the
        // single measured top-level invocation.
        client.create_escrow(
            &depositor,
            &beneficiary,
            &token,
            &Symbol::new(&env, "esc_budget"),
            &10_000,
            &5_000,
        );
        assert_within_budget(
            &env,
            "escrow::create_escrow",
            CREATE_ESCROW_MAX_INSTRUCTIONS,
            CREATE_ESCROW_MAX_WRITES,
        );
    }

    #[test]
    fn release_escrow_stays_within_resource_budget() {
        let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
        let client = deploy_and_init(&env, &admin, &contract_id);
        set_time(&env, 1_000);
        let id = Symbol::new(&env, "esc_budget");
        client.create_escrow(&depositor, &beneficiary, &token, &id, &10_000, &9_000);

        client.release_escrow(&depositor, &id);
        assert_within_budget(
            &env,
            "escrow::release_escrow",
            RELEASE_ESCROW_MAX_INSTRUCTIONS,
            RELEASE_ESCROW_MAX_WRITES,
        );
    }

    #[test]
    fn resolve_dispute_stays_within_resource_budget() {
        let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
        let client = deploy_and_init(&env, &admin, &contract_id);
        set_time(&env, 1_000);
        let id = Symbol::new(&env, "esc_budget");
        client.create_escrow(&depositor, &beneficiary, &token, &id, &10_000, &9_000);
        client.dispute_escrow(&depositor, &id);

        client.resolve_dispute(&admin, &id, &true);
        assert_within_budget(
            &env,
            "escrow::resolve_dispute",
            RESOLVE_DISPUTE_MAX_INSTRUCTIONS,
            RESOLVE_DISPUTE_MAX_WRITES,
        );
    }
}

// ---------------------------------------------------------------------------
// Role management  (#1849 coverage, #1851 access-control)
// ---------------------------------------------------------------------------

#[test]
fn test_grant_role_success() {
    let (env, admin, _, _, _, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);

    let new_pauser = Address::generate(&env);
    let role = Symbol::new(&env, logic::ROLE_PAUSER);
    assert!(!client.has_role(&role, &new_pauser));
    client.grant_role(&admin, &role, &new_pauser);
    assert!(client.has_role(&role, &new_pauser));
}

#[test]
fn test_grant_role_non_admin_panics() {
    let (env, admin, _, _, _, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);

    let stranger = Address::generate(&env);
    let role = Symbol::new(&env, logic::ROLE_PAUSER);
    assert_eq!(
        client.try_grant_role(&stranger, &role, &Address::generate(&env)),
        Err(Ok(ContractError::MissingRole))
    );
}

#[test]
fn test_revoke_role_success() {
    let (env, admin, _, _, _, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);

    let pauser = Address::generate(&env);
    let role = Symbol::new(&env, logic::ROLE_PAUSER);
    client.grant_role(&admin, &role, &pauser);
    assert!(client.has_role(&role, &pauser));
    client.revoke_role(&admin, &role, &pauser);
    assert!(!client.has_role(&role, &pauser));
}

#[test]
fn test_revoke_role_non_admin_panics() {
    let (env, admin, _, _, _, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);

    let stranger = Address::generate(&env);
    let role = Symbol::new(&env, logic::ROLE_PAUSER);
    assert_eq!(
        client.try_revoke_role(&stranger, &role, &admin),
        Err(Ok(ContractError::MissingRole))
    );
}

#[test]
fn test_has_role_false_for_ungranted() {
    let (env, admin, _, _, _, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);

    let stranger = Address::generate(&env);
    assert!(!client.has_role(&Symbol::new(&env, logic::ROLE_PAUSER), &stranger));
}

#[test]
fn test_version_returns_contract_version() {
    let (env, admin, _, _, _, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    assert_eq!(client.version(), VERSION);
}

#[test]
fn test_grant_role_idempotent() {
    let (env, admin, _, _, _, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);

    let pauser = Address::generate(&env);
    let role = Symbol::new(&env, logic::ROLE_PAUSER);
    client.grant_role(&admin, &role, &pauser);
    client.grant_role(&admin, &role, &pauser); // second call must be a no-op
    assert!(client.has_role(&role, &pauser));
}

// ---------------------------------------------------------------------------
// Pause / unpause  (#1850)
// ---------------------------------------------------------------------------

#[test]
fn test_release_while_paused_panics() {
    let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    set_time(&env, 1_000);

    let id = Symbol::new(&env, "ep1");
    client.create_escrow(&depositor, &beneficiary, &token, &id, &5_000, &9_000);
    client.pause(&admin);
    assert_eq!(
        client.try_release_escrow(&depositor, &id),
        Err(Ok(ContractError::ContractIsPaused))
    );
}

#[test]
fn test_cancel_while_paused_panics() {
    let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    set_time(&env, 1_000);

    let id = Symbol::new(&env, "ep2");
    client.create_escrow(&depositor, &beneficiary, &token, &id, &5_000, &9_000);
    client.pause(&admin);
    assert_eq!(
        client.try_cancel_escrow(&admin, &id),
        Err(Ok(ContractError::ContractIsPaused))
    );
}

#[test]
fn test_dispute_while_paused_panics() {
    let (env, admin, depositor, beneficiary, token, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    set_time(&env, 1_000);

    let id = Symbol::new(&env, "ep3");
    client.create_escrow(&depositor, &beneficiary, &token, &id, &5_000, &9_000);
    client.pause(&admin);
    assert_eq!(
        client.try_dispute_escrow(&depositor, &id),
        Err(Ok(ContractError::ContractIsPaused))
    );
}

#[test]
fn test_pause_requires_pauser_role() {
    let (env, admin, _, _, _, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);

    let stranger = Address::generate(&env);
    assert_eq!(
        client.try_pause(&stranger),
        Err(Ok(ContractError::MissingRole))
    );
}

#[test]
fn test_unpause_requires_pauser_role() {
    let (env, admin, _, _, _, contract_id) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract_id);
    client.pause(&admin);

    let stranger = Address::generate(&env);
    assert_eq!(
        client.try_unpause(&stranger),
        Err(Ok(ContractError::MissingRole))
    );
}

#[test]
fn transition_matrix_preserves_funds_on_every_invalid_edge() {
    use storage::EscrowState::{Active, Cancelled, Disputed, Released};

    // Columns: release, admin cancel, dispute, resolve to beneficiary, resolve to depositor.
    let transitions = [
        (Active, [Some(Released), Some(Cancelled), Some(Disputed), None, None]),
        (Disputed, [None, None, None, Some(Released), Some(Cancelled)]),
        (Released, [None; 5]),
        (Cancelled, [None; 5]),
    ];
    for (start, outcomes) in transitions {
        for (action, expected) in outcomes.into_iter().enumerate() {
            let (env, admin, payer, payee, token, contract) = setup_env();
            let client = deploy_and_init(&env, &admin, &contract);
            let id = Symbol::new(&env, "matrix");
            client.create_escrow(&payer, &payee, &token, &id, &100, &5_000);
            match start {
                Active => (),
                Disputed => client.dispute_escrow(&payee, &id),
                Released => client.release_escrow(&payer, &id),
                Cancelled => client.cancel_escrow(&admin, &id),
            }
            let before = client.get_escrow(&id);
            assert_eq!(before.state, start);
            let result = match action {
                0 => client.try_release_escrow(&payer, &id),
                1 => client.try_cancel_escrow(&admin, &id),
                2 => client.try_dispute_escrow(&payee, &id),
                _ => client.try_resolve_dispute(&admin, &id, &(action == 3)),
            };
            if let Some(end) = expected {
                assert_eq!(result, Ok(Ok(())));
                assert_eq!(client.get_escrow(&id).state, end);
            } else {
                let error = if action < 3 {
                    ContractError::EscrowNotActive
                } else {
                    ContractError::EscrowNotDisputed
                };
                assert_eq!(result, Err(Ok(error)));
                assert_eq!(client.get_escrow(&id), before);
            }

            let balances = TokenClient::new(&env, &token);
            let (locked, paid, refunded) = match expected.unwrap_or(start) {
                Active | Disputed => (100, 0, 0),
                Released => (0, 100, 0),
                Cancelled => (0, 0, 100),
            };
            assert_eq!(balances.balance(&contract), locked);
            assert_eq!(balances.balance(&payee), paid);
            assert_eq!(balances.balance(&payer), DEFAULT_FUND_AMOUNT - 100 + refunded);
        }
    }
}

#[test]
fn depositor_refund_opens_at_exact_expiry() {
    let (env, admin, payer, payee, token, contract) = setup_env();
    let client = deploy_and_init(&env, &admin, &contract);
    let id = Symbol::new(&env, "refund");
    client.create_escrow(&payer, &payee, &token, &id, &100, &5_000);
    set_time(&env, 4_999);
    assert_eq!(
        client.try_cancel_escrow(&payer, &id),
        Err(Ok(ContractError::NotAuthorized))
    );
    set_time(&env, 5_000);
    client.cancel_escrow(&payer, &id);
    assert_eq!(client.get_escrow(&id).state, storage::EscrowState::Cancelled);
    assert_eq!(TokenClient::new(&env, &token).balance(&payer), DEFAULT_FUND_AMOUNT);
}

fn assert_expired_action_rejected(dispute: bool) {
    for now in [5_000, 5_001] {
        let (env, admin, payer, payee, token, contract) = setup_env();
        let client = deploy_and_init(&env, &admin, &contract);
        let id = Symbol::new(&env, "expired");
        client.create_escrow(&payer, &payee, &token, &id, &100, &5_000);
        let before = client.get_escrow(&id);
        set_time(&env, now);
        let result = if dispute {
            client.try_dispute_escrow(&payee, &id)
        } else {
            client.try_release_escrow(&payer, &id)
        };
        assert!(matches!(result, Err(Ok(_))));
        assert_eq!(client.get_escrow(&id), before);
        assert_eq!(TokenClient::new(&env, &token).balance(&contract), 100);
        client.cancel_escrow(&payer, &id);
    }
}

#[test]
fn expired_escrow_cannot_be_released() {
    assert_expired_action_rejected(false);
}

#[test]
fn expired_escrow_cannot_be_disputed() {
    assert_expired_action_rejected(true);
}
