//! Dispute-path job lifecycle integration test for BlueCollar contracts.
//!
//! Tests the complete dispute resolution flow:
//! 1. Job budget escrowed by the client (escrow)
//! 2. Client disputes the escrow; a dispute is filed with a locked fee (dispute)
//! 3. Both parties submit evidence (dispute)
//! 4. Arbitrator splits the dispute fee and settles it (dispute)
//! 5. Arbitrator refunds the disputed escrow to the client (escrow)
//! 6. Reputation reflects the outcome (reputation)
//!
//! Token balances are asserted at every step, and the total supply across
//! all parties is checked at the end so no value is created or lost.

#![cfg(test)]

use soroban_sdk::{testutils::Address as _, token, Address, BytesN, Env, String, Symbol};

use bluecollar_dispute::{DisputeContractClient, DisputeOutcome, DisputeStatus};
use bluecollar_escrow::EscrowContractClient;
use bluecollar_registry::RegistryContractClient;
use bluecollar_reputation::ReputationContractClient;

const CLIENT_FUNDS: i128 = 50_000;
const WORKER_FUNDS: i128 = 1_000;
const JOB_AMOUNT: i128 = 10_000;
const ARBITRATION_FEE: i128 = 500;

/// Helper to create a zero hash for testing
fn zero_hash(env: &Env) -> BytesN<32> {
    BytesN::from_array(env, &[0u8; 32])
}

/// Deploy and initialize the dispute contract
fn setup_dispute<'a>(env: &Env, admin: &Address) -> DisputeContractClient<'a> {
    let dispute_id = env.register_contract(None, bluecollar_dispute::DisputeContract);
    let dispute = DisputeContractClient::new(env, &dispute_id);
    dispute.initialize(admin);
    dispute
}

/// Deploy and initialize the registry contract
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

/// Deploy a Stellar asset contract and mint each `(holder, amount)` pair
fn setup_token<'a>(env: &Env, admin: &Address, holders: &[(&Address, i128)]) -> token::Client<'a> {
    let token_id = env.register_stellar_asset_contract_v2(admin.clone());
    let token_admin = token::StellarAssetClient::new(env, &token_id.address());
    for (holder, amount) in holders {
        token_admin.mint(holder, amount);
    }
    token::Client::new(env, &token_id.address())
}

#[test]
// The end-to-end dispute narrative is intentionally one readable sequence.
#[allow(clippy::too_many_lines)]
fn test_complete_dispute_path_lifecycle() {
    let env = Env::default();
    env.mock_all_auths();

    let admin = Address::generate(&env);
    let client = Address::generate(&env); // Job poster (disputer)
    let worker = Address::generate(&env); // Worker (respondent)
    let arbitrator = Address::generate(&env);
    let curator = Address::generate(&env);
    let rep_mgr = Address::generate(&env);

    let registry = setup_registry(&env, &admin);
    let escrow = setup_escrow(&env, &admin);
    let dispute = setup_dispute(&env, &admin);
    let reputation = setup_reputation(&env, &admin);

    let token = setup_token(
        &env,
        &admin,
        &[(&client, CLIENT_FUNDS), (&worker, WORKER_FUNDS)],
    );
    let total_supply = CLIENT_FUNDS + WORKER_FUNDS;

    // Step 1: register the worker and authorise the arbitrator in both contracts
    registry.add_curator(&admin, &curator);
    let worker_id = Symbol::new(&env, "disputed_worker");
    registry.register(
        &worker_id,
        &worker,
        &String::from_str(&env, "Bob Contractor"),
        &Symbol::new(&env, "carpenter"),
        &zero_hash(&env),
        &zero_hash(&env),
        &curator,
    );

    escrow.grant_role(&admin, &Symbol::new(&env, "arbitrator"), &arbitrator);
    dispute.add_arbitrator(&admin, &arbitrator);
    assert!(dispute.list_arbitrators().contains(&arbitrator));

    // Step 2: job budget escrowed by the client
    let escrow_id = Symbol::new(&env, "disputed_job");
    let expiry = env.ledger().timestamp() + 1_000;
    escrow.create_escrow(
        &client,
        &worker,
        &token.address,
        &escrow_id,
        &JOB_AMOUNT,
        &expiry,
    );
    assert_eq!(token.balance(&client), CLIENT_FUNDS - JOB_AMOUNT);
    assert_eq!(token.balance(&escrow.address), JOB_AMOUNT);

    // Step 3: client disputes the escrow and files the dispute with a locked fee
    escrow.dispute_escrow(&client, &escrow_id);
    let dispute_id = Symbol::new(&env, "job_dispute_001");
    dispute.file_dispute(
        &dispute_id,
        &client,
        &worker,
        &token.address,
        &ARBITRATION_FEE,
        &String::from_str(&env, "Work not completed as specified"),
    );
    assert_eq!(
        token.balance(&client),
        CLIENT_FUNDS - JOB_AMOUNT - ARBITRATION_FEE
    );
    assert_eq!(token.balance(&dispute.address), ARBITRATION_FEE);

    let filed = dispute.get_dispute(&dispute_id).unwrap();
    assert_eq!(filed.disputer, client);
    assert_eq!(filed.respondent, worker);
    assert_eq!(filed.amount, ARBITRATION_FEE);
    assert_eq!(filed.status, DisputeStatus::Open);

    // Step 4: both parties submit evidence
    dispute.submit_evidence(
        &dispute_id,
        &worker,
        &String::from_str(&env, "Work completed according to original agreement"),
    );
    dispute.submit_evidence(
        &dispute_id,
        &client,
        &String::from_str(&env, "Photos showing incomplete work"),
    );

    // Step 5: arbitrator splits the fee, giving the worker 30% (3000 bps)
    let worker_bps = 3_000u32;
    dispute.decide(
        &dispute_id,
        &arbitrator,
        &DisputeOutcome::Split,
        &worker_bps,
    );
    dispute.settle(&dispute_id);

    let worker_share = ARBITRATION_FEE * i128::from(worker_bps) / 10_000;
    let client_share = ARBITRATION_FEE - worker_share;
    assert_eq!(worker_share, 150);
    assert_eq!(token.balance(&dispute.address), 0);
    assert_eq!(
        dispute.get_dispute(&dispute_id).unwrap().status,
        DisputeStatus::Settled
    );

    // Step 6: arbitrator refunds the disputed escrow to the client
    escrow.resolve_dispute(&arbitrator, &escrow_id, &false);
    assert_eq!(token.balance(&escrow.address), 0);

    // Client: budget refunded plus their share of the fee; worker: their share
    assert_eq!(
        token.balance(&client),
        CLIENT_FUNDS - JOB_AMOUNT - ARBITRATION_FEE + client_share + JOB_AMOUNT
    );
    assert_eq!(token.balance(&worker), WORKER_FUNDS + worker_share);

    // No value created or destroyed across the parties and contracts
    let accounted = token.balance(&client)
        + token.balance(&worker)
        + token.balance(&arbitrator)
        + token.balance(&escrow.address)
        + token.balance(&dispute.address);
    assert_eq!(accounted, total_supply);

    // Step 7: reputation reflects the poor outcome
    reputation.grant_role(&admin, &Symbol::new(&env, "rep_mgr"), &rep_mgr);
    reputation.submit_review(&rep_mgr, &worker_id, &2_000u32, &zero_hash(&env));
    let record = reputation.get_record(&worker_id);
    assert_eq!(record.review_count, 1);
    assert!(reputation.get_score(&worker_id) < 10_000);
}

#[test]
fn test_dispute_timeout_and_default_resolution() {
    let env = Env::default();
    env.mock_all_auths();

    let admin = Address::generate(&env);
    let client = Address::generate(&env);
    let worker = Address::generate(&env);

    let dispute = setup_dispute(&env, &admin);
    let token = setup_token(&env, &admin, &[(&client, 10_000)]);

    let dispute_id = Symbol::new(&env, "timeout_dispute");
    dispute.file_dispute(
        &dispute_id,
        &client,
        &worker,
        &token.address,
        &1_000,
        &String::from_str(&env, "Worker unresponsive"),
    );

    // Without an arbitrator decision the dispute stays open and funds stay locked
    let info = dispute.get_dispute(&dispute_id).unwrap();
    assert_eq!(info.status, DisputeStatus::Open);
    assert_eq!(token.balance(&dispute.address), 1_000);
    assert_eq!(token.balance(&client), 9_000);
}

#[test]
fn test_worker_wins_dispute_scenario() {
    let env = Env::default();
    env.mock_all_auths();

    let admin = Address::generate(&env);
    let client = Address::generate(&env);
    let worker = Address::generate(&env);
    let arbitrator = Address::generate(&env);
    let rep_mgr = Address::generate(&env);

    let dispute = setup_dispute(&env, &admin);
    let reputation = setup_reputation(&env, &admin);
    let token = setup_token(&env, &admin, &[(&client, 10_000), (&worker, 1_000)]);

    dispute.add_arbitrator(&admin, &arbitrator);

    let dispute_id = Symbol::new(&env, "worker_wins");
    dispute.file_dispute(
        &dispute_id,
        &client,
        &worker,
        &token.address,
        &1_000,
        &String::from_str(&env, "Client claims unsatisfactory work"),
    );
    dispute.submit_evidence(
        &dispute_id,
        &worker,
        &String::from_str(&env, "Work completed exactly as specified with photos"),
    );

    // Arbitrator releases the locked fee to the worker in full
    dispute.decide(
        &dispute_id,
        &arbitrator,
        &DisputeOutcome::ReleaseRespondent,
        &0,
    );
    dispute.settle(&dispute_id);

    assert_eq!(token.balance(&worker), 2_000);
    assert_eq!(token.balance(&client), 9_000);
    assert_eq!(token.balance(&dispute.address), 0);
    assert_eq!(
        dispute.get_dispute(&dispute_id).unwrap().status,
        DisputeStatus::Settled
    );

    // Vindicated worker receives a perfect review
    reputation.grant_role(&admin, &Symbol::new(&env, "rep_mgr"), &rep_mgr);
    reputation.submit_review(
        &rep_mgr,
        &Symbol::new(&env, "worker_wins"),
        &10_000u32,
        &zero_hash(&env),
    );
    assert_eq!(
        reputation.get_score(&Symbol::new(&env, "worker_wins")),
        10_000
    );
}
