//! Authorization-failure coverage for guarded cross-contract entry points (issue #2078).
//!
//! These tests deliberately avoid `Env::mock_all_auths`. Every environment starts
//! with *no* authorisation, and each signature a call needs is granted explicitly
//! with `mock_auths` for exactly one signer and one invocation. That proves:
//!
//! - guarded functions reject callers that did not authorise the call;
//! - a rejected call leaves balances and stored state untouched;
//! - the same call succeeds only when the *right* signer authorised it.

#![cfg(test)]

use soroban_sdk::{
    testutils::{Address as _, MockAuth, MockAuthInvoke},
    token, Address, BytesN, Env, IntoVal, String, Symbol, Val, Vec,
};

use bluecollar_dispute::{DisputeContract, DisputeContractClient, DisputeOutcome, DisputeStatus};
use bluecollar_escrow::{EscrowContract, EscrowContractClient};
use bluecollar_job_registry::{JobRegistryContract, JobRegistryContractClient};

const FUNDS: i128 = 10_000;
const AMOUNT: i128 = 1_000;

/// Grant `signer` authorisation for exactly one call to `fn_name` on `contract`,
/// optionally with the token sub-invocations that call performs.
fn allow(
    env: &Env,
    signer: &Address,
    contract: &Address,
    fn_name: &str,
    args: Vec<Val>,
    sub_invokes: &[MockAuthInvoke],
) {
    env.mock_auths(&[MockAuth {
        address: signer,
        invoke: &MockAuthInvoke {
            contract,
            fn_name,
            args,
            sub_invokes,
        },
    }]);
}

/// Deploy a Stellar asset and mint `FUNDS` to `holder`, authorising only the mint.
fn fund<'a>(env: &'a Env, token_admin: &Address, holder: &Address) -> token::Client<'a> {
    let sac = env.register_stellar_asset_contract_v2(token_admin.clone());
    let token_addr = sac.address();
    allow(
        env,
        token_admin,
        &token_addr,
        "mint",
        Vec::from_array(env, [holder.into_val(env), FUNDS.into_val(env)]),
        &[],
    );
    token::StellarAssetClient::new(env, &token_addr).mint(holder, &FUNDS);
    token::Client::new(env, &token_addr)
}

/// A rejected call must surface as a host-level (invocation) failure. Contract
/// errors come back as `Err(Ok(_))`, and conversion problems as `Ok(Err(_))`, so
/// only `Err(Err(_))` proves the signature check itself refused the call.
fn assert_auth_rejected<T, E, X, Y>(result: Result<Result<T, E>, Result<X, Y>>) {
    assert!(
        matches!(result, Err(Err(_))),
        "expected the call to fail authorisation at the host level"
    );
}

// ─────────────────────────────────────────────────────────────────────────────
// Escrow
// ─────────────────────────────────────────────────────────────────────────────

#[test]
fn escrow_create_without_depositor_auth_is_rejected_and_moves_nothing() {
    let env = Env::default();
    let admin = Address::generate(&env);
    let depositor = Address::generate(&env);
    let beneficiary = Address::generate(&env);

    let token = fund(&env, &admin, &depositor);
    let escrow_addr = env.register_contract(None, EscrowContract);
    let escrow = EscrowContractClient::new(&env, &escrow_addr);
    allow(
        &env,
        &admin,
        &escrow_addr,
        "initialize",
        Vec::from_array(&env, [admin.into_val(&env)]),
        &[],
    );
    escrow.initialize(&admin);

    // No authorisation at all: the depositor's signature is missing.
    let expiry = env.ledger().timestamp() + 100;
    let result = escrow.try_create_escrow(
        &depositor,
        &beneficiary,
        &token.address,
        &Symbol::new(&env, "unauth"),
        &AMOUNT,
        &expiry,
    );
    assert_auth_rejected(result);

    assert_eq!(token.balance(&depositor), FUNDS);
    assert_eq!(token.balance(&escrow_addr), 0);
    assert_eq!(escrow.list_escrows().len(), 0);
}

#[test]
fn escrow_create_signed_by_a_stranger_is_rejected() {
    let env = Env::default();
    let admin = Address::generate(&env);
    let depositor = Address::generate(&env);
    let stranger = Address::generate(&env);
    let beneficiary = Address::generate(&env);

    let token = fund(&env, &admin, &depositor);
    let escrow_addr = env.register_contract(None, EscrowContract);
    let escrow = EscrowContractClient::new(&env, &escrow_addr);
    allow(
        &env,
        &admin,
        &escrow_addr,
        "initialize",
        Vec::from_array(&env, [admin.into_val(&env)]),
        &[],
    );
    escrow.initialize(&admin);

    let id = Symbol::new(&env, "wrong_signer");
    let expiry = env.ledger().timestamp() + 100;
    let args = Vec::from_array(
        &env,
        [
            depositor.into_val(&env),
            beneficiary.into_val(&env),
            token.address.into_val(&env),
            id.into_val(&env),
            AMOUNT.into_val(&env),
            expiry.into_val(&env),
        ],
    );
    // The stranger signs a call whose depositor argument is someone else.
    allow(
        &env,
        &stranger,
        &escrow_addr,
        "create_escrow",
        args.clone(),
        &[],
    );
    let result = escrow.try_create_escrow(
        &depositor,
        &beneficiary,
        &token.address,
        &id,
        &AMOUNT,
        &expiry,
    );
    assert_auth_rejected(result);
    assert_eq!(token.balance(&depositor), FUNDS);
    assert_eq!(escrow.list_escrows().len(), 0);
}

#[test]
fn escrow_create_with_targeted_depositor_auth_succeeds_then_release_needs_a_party() {
    let env = Env::default();
    let admin = Address::generate(&env);
    let depositor = Address::generate(&env);
    let beneficiary = Address::generate(&env);
    let stranger = Address::generate(&env);

    let token = fund(&env, &admin, &depositor);
    let escrow_addr = env.register_contract(None, EscrowContract);
    let escrow = EscrowContractClient::new(&env, &escrow_addr);
    allow(
        &env,
        &admin,
        &escrow_addr,
        "initialize",
        Vec::from_array(&env, [admin.into_val(&env)]),
        &[],
    );
    escrow.initialize(&admin);

    let id = Symbol::new(&env, "targeted");
    let expiry = env.ledger().timestamp() + 100;
    let create_args = Vec::from_array(
        &env,
        [
            depositor.into_val(&env),
            beneficiary.into_val(&env),
            token.address.into_val(&env),
            id.into_val(&env),
            AMOUNT.into_val(&env),
            expiry.into_val(&env),
        ],
    );
    // The depositor authorises the escrow call and the token pull it performs.
    let transfer_args = Vec::from_array(
        &env,
        [
            depositor.into_val(&env),
            escrow_addr.into_val(&env),
            AMOUNT.into_val(&env),
        ],
    );
    let transfer = MockAuthInvoke {
        contract: &token.address,
        fn_name: "transfer",
        args: transfer_args,
        sub_invokes: &[],
    };
    allow(
        &env,
        &depositor,
        &escrow_addr,
        "create_escrow",
        create_args,
        core::slice::from_ref(&transfer),
    );
    escrow.create_escrow(
        &depositor,
        &beneficiary,
        &token.address,
        &id,
        &AMOUNT,
        &expiry,
    );
    assert_eq!(token.balance(&escrow_addr), AMOUNT);
    assert_eq!(token.balance(&depositor), FUNDS - AMOUNT);

    // Unsigned, a stranger's release is refused at the host (auth) layer.
    assert_auth_rejected(escrow.try_release_escrow(&stranger, &id));
    assert_eq!(token.balance(&escrow_addr), AMOUNT);
    assert_eq!(token.balance(&beneficiary), 0);

    // Signed by the stranger, the same call reaches the contract, which refuses
    // it as a non-party. That is a contract error, not an auth failure.
    let release_args = Vec::from_array(&env, [stranger.into_val(&env), id.into_val(&env)]);
    allow(
        &env,
        &stranger,
        &escrow_addr,
        "release_escrow",
        release_args,
        &[],
    );
    assert!(matches!(
        escrow.try_release_escrow(&stranger, &id),
        Err(Ok(_))
    ));
    assert_eq!(token.balance(&escrow_addr), AMOUNT);
}

// ─────────────────────────────────────────────────────────────────────────────
// Dispute
// ─────────────────────────────────────────────────────────────────────────────

#[test]
fn dispute_admin_and_arbitrator_functions_reject_unauthorised_callers() {
    let env = Env::default();
    let admin = Address::generate(&env);
    let client = Address::generate(&env);
    let worker = Address::generate(&env);
    let arbitrator = Address::generate(&env);

    let token = fund(&env, &admin, &client);
    let dispute_addr = env.register_contract(None, DisputeContract);
    let dispute = DisputeContractClient::new(&env, &dispute_addr);
    allow(
        &env,
        &admin,
        &dispute_addr,
        "initialize",
        Vec::from_array(&env, [admin.into_val(&env)]),
        &[],
    );
    dispute.initialize(&admin);

    // Adding an arbitrator without the admin's signature is rejected.
    assert_auth_rejected(dispute.try_add_arbitrator(&admin, &arbitrator));
    assert_eq!(dispute.list_arbitrators().len(), 0);

    // The admin's signature is enough to add one.
    allow(
        &env,
        &admin,
        &dispute_addr,
        "add_arbitrator",
        Vec::from_array(&env, [admin.into_val(&env), arbitrator.into_val(&env)]),
        &[],
    );
    dispute.add_arbitrator(&admin, &arbitrator);
    assert!(dispute.list_arbitrators().contains(&arbitrator));

    // Filing a dispute locks the disputer's funds, so the disputer must sign.
    let id = Symbol::new(&env, "unauth_dispute");
    let evidence = String::from_str(&env, "evidence");
    assert_auth_rejected(dispute.try_file_dispute(
        &id,
        &client,
        &worker,
        &token.address,
        &AMOUNT,
        &evidence,
    ));
    assert_eq!(token.balance(&dispute_addr), 0);
    assert!(dispute.get_dispute(&id).is_none());

    // Once filed, only the arbitrator may decide, and an unsigned decide is rejected.
    let transfer = MockAuthInvoke {
        contract: &token.address,
        fn_name: "transfer",
        args: Vec::from_array(
            &env,
            [
                client.into_val(&env),
                dispute_addr.into_val(&env),
                AMOUNT.into_val(&env),
            ],
        ),
        sub_invokes: &[],
    };
    allow(
        &env,
        &client,
        &dispute_addr,
        "file_dispute",
        Vec::from_array(
            &env,
            [
                id.into_val(&env),
                client.into_val(&env),
                worker.into_val(&env),
                token.address.into_val(&env),
                AMOUNT.into_val(&env),
                evidence.into_val(&env),
            ],
        ),
        core::slice::from_ref(&transfer),
    );
    dispute.file_dispute(&id, &client, &worker, &token.address, &AMOUNT, &evidence);

    assert_auth_rejected(dispute.try_decide(
        &id,
        &arbitrator,
        &DisputeOutcome::ReleaseRespondent,
        &0,
    ));
    assert_eq!(
        dispute.get_dispute(&id).unwrap().status,
        DisputeStatus::Open
    );
    assert_eq!(token.balance(&dispute_addr), AMOUNT);
}

// ─────────────────────────────────────────────────────────────────────────────
// Job registry
// ─────────────────────────────────────────────────────────────────────────────

#[test]
fn job_registry_post_and_complete_require_the_matching_party() {
    let env = Env::default();
    let admin = Address::generate(&env);
    let poster = Address::generate(&env);
    let worker = Address::generate(&env);
    let token = Address::generate(&env);

    let jobs_addr = env.register_contract(None, JobRegistryContract);
    let jobs = JobRegistryContractClient::new(&env, &jobs_addr);
    allow(
        &env,
        &admin,
        &jobs_addr,
        "initialize",
        Vec::from_array(&env, [admin.into_val(&env)]),
        &[],
    );
    jobs.initialize(&admin);

    let job_id = Symbol::new(&env, "job_auth");
    let category = Symbol::new(&env, "plumber");
    let hash = BytesN::from_array(&env, &[7u8; 32]);

    // Posting without the poster's signature is rejected and leaves no job behind.
    assert_auth_rejected(jobs.try_post_job(&poster, &job_id, &category, &hash, &AMOUNT, &token));
    assert_eq!(jobs.list_jobs().len(), 0);

    allow(
        &env,
        &poster,
        &jobs_addr,
        "post_job",
        Vec::from_array(
            &env,
            [
                poster.into_val(&env),
                job_id.into_val(&env),
                category.into_val(&env),
                hash.clone().into_val(&env),
                AMOUNT.into_val(&env),
                token.clone().into_val(&env),
            ],
        ),
        &[],
    );
    jobs.post_job(&poster, &job_id, &category, &hash, &AMOUNT, &token);

    // An unsigned completion is refused at the host (auth) layer.
    assert_auth_rejected(jobs.try_complete_job(&worker, &job_id));

    // Signed by the worker, the call reaches the contract, which refuses it
    // because the job was never assigned. That is a contract error.
    let complete_args = Vec::from_array(&env, [worker.into_val(&env), job_id.into_val(&env)]);
    allow(
        &env,
        &worker,
        &jobs_addr,
        "complete_job",
        complete_args,
        &[],
    );
    assert!(matches!(
        jobs.try_complete_job(&worker, &job_id),
        Err(Ok(_))
    ));
    // The job never left its unassigned state.
    assert!(jobs.get_job(&job_id).worker.is_none());
}
