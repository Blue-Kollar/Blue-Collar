//! Happy-path job lifecycle integration test for BlueCollar contracts.
//!
//! Tests the complete flow:
//! 1. Worker registered and activated (registry)
//! 2. Job budget escrowed by the client (escrow)
//! 3. Escrow released to the worker on completion (escrow)
//! 4. Review recorded for the worker (reputation)
//!
//! Every balance movement is asserted on the token ledger, so a lost or
//! duplicated stroop fails the test.

#![cfg(test)]

use soroban_sdk::{
    testutils::{Address as _, Ledger as _},
    token, Address, BytesN, Env, String, Symbol,
};

use bluecollar_escrow::EscrowContractClient;
use bluecollar_registry::RegistryContractClient;
use bluecollar_reputation::ReputationContractClient;

const CLIENT_FUNDS: i128 = 100_000;
const JOB_BUDGET: i128 = 10_000;

/// Helper to create a zero hash for testing
fn zero_hash(env: &Env) -> BytesN<32> {
    BytesN::from_array(env, &[0u8; 32])
}

/// Deploy and initialize the registry contract with basic roles
fn setup_registry<'a>(env: &Env, admin: &Address) -> RegistryContractClient<'a> {
    let registry_id = env.register_contract(None, bluecollar_registry::RegistryContract);
    let registry = RegistryContractClient::new(env, &registry_id);
    registry.initialize(admin);
    registry.grant_role(
        admin,
        &Symbol::new(env, bluecollar_registry::ROLE_CURATOR_MGR),
        admin,
    );
    registry
}

/// Deploy and initialize the escrow contract
fn setup_escrow<'a>(env: &Env, admin: &Address) -> EscrowContractClient<'a> {
    let escrow_id = env.register_contract(None, bluecollar_escrow::EscrowContract);
    let escrow = EscrowContractClient::new(env, &escrow_id);
    escrow.initialize(admin);
    escrow
}

/// Deploy and initialize the reputation contract
fn setup_reputation<'a>(env: &Env, admin: &Address) -> ReputationContractClient<'a> {
    let reputation_id = env.register_contract(None, bluecollar_reputation::ReputationContract);
    let reputation = ReputationContractClient::new(env, &reputation_id);
    reputation.initialize(admin);
    reputation
}

/// Deploy a Stellar asset contract and mint `amount` to `initial_holder`
fn setup_token<'a>(
    env: &Env,
    admin: &Address,
    initial_holder: &Address,
    amount: i128,
) -> token::Client<'a> {
    let token_id = env.register_stellar_asset_contract_v2(admin.clone());
    let token_admin = token::StellarAssetClient::new(env, &token_id.address());
    token_admin.mint(initial_holder, &amount);
    token::Client::new(env, &token_id.address())
}

#[test]
fn test_complete_happy_path_job_lifecycle() {
    let env = Env::default();
    env.mock_all_auths();

    let admin = Address::generate(&env);
    let client = Address::generate(&env); // Job poster
    let worker_wallet = Address::generate(&env); // Worker's wallet address
    let curator = Address::generate(&env); // Registry curator
    let rep_mgr = Address::generate(&env); // Reputation manager

    let registry = setup_registry(&env, &admin);
    let escrow = setup_escrow(&env, &admin);
    let reputation = setup_reputation(&env, &admin);
    let token = setup_token(&env, &admin, &client, CLIENT_FUNDS);

    // Step 1: register the worker in the registry
    registry.add_curator(&admin, &curator);
    let worker_id = Symbol::new(&env, "worker_001");
    registry.register(
        &worker_id,
        &worker_wallet,
        &String::from_str(&env, "Alice Plumber"),
        &Symbol::new(&env, "plumber"),
        &zero_hash(&env),
        &zero_hash(&env),
        &curator,
    );
    let worker_info = registry.get_worker(&worker_id).unwrap();
    assert!(worker_info.is_active);
    assert_eq!(worker_info.wallet, worker_wallet);

    // Step 2: client escrows the job budget
    let escrow_id = Symbol::new(&env, "job_escrow_001");
    let expiry = env.ledger().timestamp() + 1_000;
    escrow.create_escrow(
        &client,
        &worker_wallet,
        &token.address,
        &escrow_id,
        &JOB_BUDGET,
        &expiry,
    );

    let record = escrow.get_escrow(&escrow_id);
    assert_eq!(record.depositor, client);
    assert_eq!(record.beneficiary, worker_wallet);
    assert_eq!(record.amount, JOB_BUDGET);
    assert_eq!(token.balance(&client), CLIENT_FUNDS - JOB_BUDGET);
    assert_eq!(token.balance(&escrow.address), JOB_BUDGET);

    // Step 3: job completed, client releases the escrow to the worker
    escrow.release_escrow(&client, &escrow_id);
    assert_eq!(token.balance(&worker_wallet), JOB_BUDGET);
    assert_eq!(token.balance(&escrow.address), 0);
    assert_eq!(token.balance(&client), CLIENT_FUNDS - JOB_BUDGET);

    // Step 4: reputation recorded for the completed job
    reputation.grant_role(&admin, &Symbol::new(&env, "rep_mgr"), &rep_mgr);
    reputation.submit_review(&rep_mgr, &worker_id, &10_000u32, &zero_hash(&env));
    let worker_record = reputation.get_record(&worker_id);
    assert_eq!(worker_record.review_count, 1);
    assert!(reputation.get_score(&worker_id) > 0);
}

#[test]
fn test_escrow_expiry_cancellation_flow() {
    let env = Env::default();
    env.mock_all_auths();

    let admin = Address::generate(&env);
    let client = Address::generate(&env);
    let worker = Address::generate(&env);

    let escrow = setup_escrow(&env, &admin);
    let token = setup_token(&env, &admin, &client, 50_000);

    let escrow_id = Symbol::new(&env, "short_escrow");
    let start = env.ledger().timestamp();
    let expiry = start + 100;
    escrow.create_escrow(
        &client,
        &worker,
        &token.address,
        &escrow_id,
        &5_000,
        &expiry,
    );
    assert_eq!(token.balance(&client), 45_000);

    // Cancelling before expiry is refused for the depositor
    assert!(escrow.try_cancel_escrow(&client, &escrow_id).is_err());
    assert_eq!(token.balance(&client), 45_000);

    // After expiry the depositor may cancel and is refunded in full
    env.ledger().with_mut(|info| {
        info.timestamp = expiry + 1;
    });
    escrow.cancel_escrow(&client, &escrow_id);
    assert_eq!(token.balance(&client), 50_000);
    assert_eq!(token.balance(&worker), 0);
    assert_eq!(token.balance(&escrow.address), 0);
}
