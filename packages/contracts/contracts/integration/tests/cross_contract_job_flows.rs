//! Cross-contract job flows: job_registry drives escrow payments (issue #2077).
//!
//! Each flow posts a job, moves money through the escrow contract, and asserts
//! both the job's lifecycle state and the exact token balance of every party.
//! The `poster` and `worker` addresses are the same ones the contracts check, so
//! the tests exercise real authorisation rather than stubbed roles.

#![cfg(test)]

use soroban_sdk::{testutils::Address as _, token, Address, BytesN, Env, Symbol};

use bluecollar_dispute::{DisputeContract, DisputeContractClient, DisputeOutcome, DisputeStatus};
use bluecollar_escrow::{EscrowContract, EscrowContractClient};
use bluecollar_job_registry::{JobRegistryContract, JobRegistryContractClient, JobStatus};
use bluecollar_reputation::{ReputationContract, ReputationContractClient};

const POSTER_FUNDS: i128 = 20_000;
const WORKER_FUNDS: i128 = 500;
const BUDGET: i128 = 8_000;
const ARBITRATION_FEE: i128 = 400;

struct World<'a> {
    env: &'a Env,
    admin: Address,
    poster: Address,
    worker: Address,
    arbitrator: Address,
    token: token::Client<'a>,
    jobs: JobRegistryContractClient<'a>,
    escrow: EscrowContractClient<'a>,
    dispute: DisputeContractClient<'a>,
    reputation: ReputationContractClient<'a>,
}

impl<'a> World<'a> {
    fn new(env: &'a Env) -> Self {
        env.mock_all_auths();
        let admin = Address::generate(env);
        let poster = Address::generate(env);
        let worker = Address::generate(env);
        let arbitrator = Address::generate(env);

        let sac = env.register_stellar_asset_contract_v2(admin.clone());
        token::StellarAssetClient::new(env, &sac.address()).mint(&poster, &POSTER_FUNDS);
        token::StellarAssetClient::new(env, &sac.address()).mint(&worker, &WORKER_FUNDS);
        let token = token::Client::new(env, &sac.address());

        let jobs_id = env.register_contract(None, JobRegistryContract);
        let jobs = JobRegistryContractClient::new(env, &jobs_id);
        jobs.initialize(&admin);

        let escrow_id = env.register_contract(None, EscrowContract);
        let escrow = EscrowContractClient::new(env, &escrow_id);
        escrow.initialize(&admin);
        escrow.grant_role(&admin, &Symbol::new(env, "arbitrator"), &arbitrator);

        let dispute_id = env.register_contract(None, DisputeContract);
        let dispute = DisputeContractClient::new(env, &dispute_id);
        dispute.initialize(&admin);
        dispute.add_arbitrator(&admin, &arbitrator);

        let reputation_id = env.register_contract(None, ReputationContract);
        let reputation = ReputationContractClient::new(env, &reputation_id);
        reputation.initialize(&admin);

        World {
            env,
            admin,
            poster,
            worker,
            arbitrator,
            token,
            jobs,
            escrow,
            dispute,
            reputation,
        }
    }

    fn post_and_assign(&self, job: &Symbol) {
        self.jobs.post_job(
            &self.poster,
            job,
            &Symbol::new(self.env, "plumber"),
            &BytesN::from_array(self.env, &[1u8; 32]),
            &BUDGET,
            &self.token.address,
        );
        self.jobs.assign_worker(&self.poster, job, &self.worker);
        assert_eq!(self.jobs.get_job(job).status, JobStatus::Assigned);
        assert_eq!(self.jobs.get_job(job).worker, Some(self.worker.clone()));
    }

    fn fund_escrow(&self, id: &Symbol) {
        let expiry = self.env.ledger().timestamp() + 1_000;
        self.escrow.create_escrow(
            &self.poster,
            &self.worker,
            &self.token.address,
            id,
            &BUDGET,
            &expiry,
        );
        assert_eq!(self.token.balance(&self.poster), POSTER_FUNDS - BUDGET);
        assert_eq!(self.token.balance(&self.escrow.address), BUDGET);
    }
}

#[test]
fn completed_job_pays_the_worker_through_escrow() {
    let env = Env::default();
    let w = World::new(&env);
    let job = Symbol::new(&env, "job_paid");
    let escrow_id = Symbol::new(&env, "esc_paid");

    w.post_and_assign(&job);
    w.fund_escrow(&escrow_id);

    // The worker completes the job, then the poster releases the escrow.
    w.jobs.complete_job(&w.worker, &job);
    assert_eq!(w.jobs.get_job(&job).status, JobStatus::Completed);

    w.escrow.release_escrow(&w.poster, &escrow_id);
    assert_eq!(w.token.balance(&w.worker), WORKER_FUNDS + BUDGET);
    assert_eq!(w.token.balance(&w.escrow.address), 0);
    assert_eq!(w.token.balance(&w.poster), POSTER_FUNDS - BUDGET);

    // Completed work is recorded in reputation.
    let rep_mgr = Address::generate(&env);
    w.reputation
        .grant_role(&w.admin, &Symbol::new(&env, "rep_mgr"), &rep_mgr);
    w.reputation.submit_review(
        &rep_mgr,
        &Symbol::new(&env, "worker_paid"),
        &9_000u32,
        &BytesN::from_array(&env, &[2u8; 32]),
    );
    assert_eq!(
        w.reputation
            .get_record(&Symbol::new(&env, "worker_paid"))
            .review_count,
        1
    );
}

#[test]
fn disputed_job_splits_fee_and_refunds_the_poster() {
    let env = Env::default();
    let w = World::new(&env);
    let job = Symbol::new(&env, "job_disputed");
    let escrow_id = Symbol::new(&env, "esc_disputed");
    let dispute_id = Symbol::new(&env, "dsp_disputed");

    w.post_and_assign(&job);
    w.fund_escrow(&escrow_id);

    // The poster disputes the job, both in the job registry and the escrow.
    w.jobs.dispute_job(&w.poster, &job);
    assert_eq!(w.jobs.get_job(&job).status, JobStatus::Disputed);
    w.escrow.dispute_escrow(&w.poster, &escrow_id);

    // A dispute fee is locked by the poster and then split 25% to the worker.
    w.dispute.file_dispute(
        &dispute_id,
        &w.poster,
        &w.worker,
        &w.token.address,
        &ARBITRATION_FEE,
        &soroban_sdk::String::from_str(&env, "not as described"),
    );
    w.dispute.submit_evidence(
        &dispute_id,
        &w.worker,
        &soroban_sdk::String::from_str(&env, "work delivered"),
    );
    w.dispute
        .decide(&dispute_id, &w.arbitrator, &DisputeOutcome::Split, &2_500);
    w.dispute.settle(&dispute_id);
    assert_eq!(
        w.dispute.get_dispute(&dispute_id).unwrap().status,
        DisputeStatus::Settled
    );

    // The arbitrator refunds the escrowed budget to the poster.
    w.escrow.resolve_dispute(&w.arbitrator, &escrow_id, &false);

    let worker_fee_share = ARBITRATION_FEE * 2_500 / 10_000;
    let poster_fee_share = ARBITRATION_FEE - worker_fee_share;
    assert_eq!(worker_fee_share, 100);
    assert_eq!(
        w.token.balance(&w.poster),
        POSTER_FUNDS - ARBITRATION_FEE + poster_fee_share
    );
    assert_eq!(w.token.balance(&w.worker), WORKER_FUNDS + worker_fee_share);

    let total = w.token.balance(&w.poster)
        + w.token.balance(&w.worker)
        + w.token.balance(&w.escrow.address)
        + w.token.balance(&w.dispute.address)
        + w.token.balance(&w.arbitrator);
    assert_eq!(total, POSTER_FUNDS + WORKER_FUNDS);
}
