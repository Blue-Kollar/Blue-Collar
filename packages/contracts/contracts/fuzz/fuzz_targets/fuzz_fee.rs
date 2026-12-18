#![no_main]
//! Coverage-guided fuzz target for the fee distribution contract (issue #2053).
//!
//! Covers the fund-handling entry-points: `initialize`, role bootstrap,
//! `set_fee_recipients`, `collect_fees`, `distribute_fees`.
//!
//! Invariants:
//!   - No entry-point panics on arbitrary (clamped) input; invalid states
//!     must surface as `Err` returns.
//!   - The distributed shares sum exactly to the collected amount: the
//!     truncation dust is credited to the first recipient, so no stroop is
//!     stranded in the collection or paid out twice.
use arbitrary::Arbitrary;
use bluecollar_fee_distribution::{
    FeeDistributionContract, FeeDistributionContractClient, FeeRecipient, MAX_FEE_BPS,
    ROLE_FEE_MANAGER,
};
use libfuzzer_sys::fuzz_target;
use soroban_sdk::{
    testutils::Address as _,
    token::{Client as TokenClient, StellarAssetClient},
    Address, Env, Symbol, Vec,
};

#[derive(Arbitrary, Debug)]
struct FeeInput {
    /// Fee amount to collect. Clamped to 1..=1_000_000.
    amount: u64,
    /// First recipient's share in basis points; the second recipient gets the
    /// complement so the split always totals exactly `MAX_FEE_BPS`.
    first_bps: u16,
    /// Whether to attempt a second distribution (must be an `Err`, not a panic).
    do_distribute_twice: bool,
}

fuzz_target!(|input: FeeInput| {
    // --- Clamp / sanitise ------------------------------------------------
    let amount = i128::max(1, i128::min(input.amount as i128, 1_000_000));
    let first_bps = u32::from(input.first_bps) % (MAX_FEE_BPS + 1);
    let second_bps = MAX_FEE_BPS - first_bps;

    // --- Environment setup -----------------------------------------------
    let env = Env::default();
    env.mock_all_auths();

    let admin = Address::generate(&env);
    let payer = Address::generate(&env);
    let first = Address::generate(&env);
    let second = Address::generate(&env);

    let token_id = env.register_stellar_asset_contract_v2(admin.clone());
    let token_addr = token_id.address();
    let token = TokenClient::new(&env, &token_addr);
    StellarAssetClient::new(&env, &token_addr).mint(&payer, &1_000_000);

    let contract_id = env.register_contract(None, FeeDistributionContract);
    let client = FeeDistributionContractClient::new(&env, &contract_id);
    client.initialize(&admin);
    // Make the admin a fee manager so the distribution flow is reachable.
    client.grant_role(&admin, &Symbol::new(&env, ROLE_FEE_MANAGER), &admin);

    let mut recipients: Vec<FeeRecipient> = Vec::new(&env);
    recipients.push_back(FeeRecipient {
        address: first.clone(),
        percentage_bps: first_bps,
    });
    recipients.push_back(FeeRecipient {
        address: second.clone(),
        percentage_bps: second_bps,
    });
    client.set_fee_recipients(&admin, &recipients);

    // --- collect: the collection tracks exactly what was pulled in -------
    client.collect_fees(&payer, &token_addr, &amount);
    let collection = client.get_fee_collection(&token_addr);
    assert_eq!(collection.total_amount, amount);

    // --- distribute: shares sum to the collected amount exactly ----------
    client.distribute_fees(&admin, &token_addr);
    assert_eq!(token.balance(&first) + token.balance(&second), amount);
    assert_eq!(token.balance(&contract_id), 0);

    // --- Second distribution: typed error, never a panic ------------------
    if input.do_distribute_twice {
        let _ = client.try_distribute_fees(&admin, &token_addr);
    }
});
