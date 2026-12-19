#![no_main]
//! Coverage-guided fuzz target for the insurance pool contract (issue #2053).
//!
//! Covers the fund-handling entry-points: `initialize`, role bootstrap,
//! `contribute`, `file_claim`, `approve_claim`, and `pay_claim`.
//!
//! Invariants:
//!   - No entry-point panics on arbitrary (clamped) input; invalid states
//!     must surface as `Err` returns.
//!   - Funds are conserved: the contributor balance plus the pool (contract)
//!     balance always equals the minted token supply.
use arbitrary::Arbitrary;
use bluecollar_insurance_pool::{
    InsurancePoolContract, InsurancePoolContractClient, ROLE_CLAIMS_MGR,
};
use libfuzzer_sys::fuzz_target;
use soroban_sdk::{
    testutils::Address as _,
    token::{Client as TokenClient, StellarAssetClient},
    Address, Env, Symbol,
};

#[derive(Arbitrary, Debug)]
struct PoolInput {
    /// Contribution amount. Clamped to 1..=1_000_000.
    contribution: u64,
    /// Claim amount. Clamped to 1..=contribution so the payout is payable.
    claim_amount: u64,
    /// Pool premium in basis points. Clamped to 0..=10_000.
    premium_bps: u16,
    /// Claim id suffix — kept short so it always fits in a Soroban Symbol.
    claim_suffix: u8,
    /// Whether to drive the claim lifecycle after contributing.
    do_claim: bool,
}

fuzz_target!(|input: PoolInput| {
    // --- Clamp / sanitise ------------------------------------------------
    let contribution = i128::max(1, i128::min(input.contribution as i128, 1_000_000));
    let claim_amount = i128::max(1, i128::min(input.claim_amount as i128, contribution));
    let premium_bps = u32::from(input.premium_bps) % 10_001;

    // --- Environment setup -----------------------------------------------
    let env = Env::default();
    env.mock_all_auths();

    let claim_id = Symbol::new(&env, &format!("c{:03}", u32::from(input.claim_suffix) % 100));

    let admin = Address::generate(&env);
    let member = Address::generate(&env);

    let token_id = env.register_stellar_asset_contract_v2(admin.clone());
    let token_addr = token_id.address();
    let token = TokenClient::new(&env, &token_addr);
    StellarAssetClient::new(&env, &token_addr).mint(&member, &1_000_000);

    let contract_id = env.register_contract(None, InsurancePoolContract);
    let client = InsurancePoolContractClient::new(&env, &contract_id);
    client.initialize(&admin, &token_addr, &premium_bps);
    // Make the admin a claims manager so the claim flow is reachable.
    client.grant_role(&admin, &Symbol::new(&env, ROLE_CLAIMS_MGR), &admin);

    // --- contribute: pool balance tracks the locked funds -----------------
    client.contribute(&member, &token_addr, &contribution);
    let stats = client.get_pool_stats(&token_addr);
    assert_eq!(stats.total_balance, contribution);

    // --- claim lifecycle: payout returns funds to the member -------------
    if input.do_claim {
        client.file_claim(&member, &claim_id, &claim_amount);
        client.approve_claim(&admin, &claim_id);
        client.pay_claim(&admin, &claim_id, &token_addr);
    }

    // --- Conservation: member + pool balances equal the minted supply -----
    let member_balance = token.balance(&member);
    let pool_balance = token.balance(&contract_id);
    assert_eq!(member_balance + pool_balance, 1_000_000);
});
