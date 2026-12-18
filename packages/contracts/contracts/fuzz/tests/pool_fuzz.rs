//! Property-based fuzz tests for the insurance pool contract (issue #2053).
//!
//! Fund-handling invariants: contributions are accounted exactly, paid claims
//! return funds to the member, and the member + pool token balances always sum
//! to the minted supply.

use proptest::prelude::*;
use soroban_sdk::{
    testutils::Address as _,
    token::{Client as TokenClient, StellarAssetClient},
    Address, Env, Symbol,
};

use bluecollar_insurance_pool::{
    InsurancePoolContract, InsurancePoolContractClient, ROLE_CLAIMS_MGR,
};

/// Generate a random positive pool amount (1 to 1_000_000).
fn arb_amount() -> impl Strategy<Value = i128> {
    (1i128..=1_000_000i128).prop_map(|v| v)
}

/// Generate a random claim share in basis points (1 to 10_000).
fn arb_claim_bps() -> impl Strategy<Value = u32> {
    (1u32..=10_000u32).prop_map(|v| v)
}

proptest! {
    /// Contributions must be tracked exactly and locked in the pool contract.
    #[test]
    fn fuzz_pool_contribution_accounting(amount in arb_amount()) {
        let env = Env::default();
        env.mock_all_auths();

        let admin = Address::generate(&env);
        let member = Address::generate(&env);

        let token_id = env.register_stellar_asset_contract_v2(admin.clone());
        let token_addr = token_id.address();
        let token = TokenClient::new(&env, &token_addr);
        StellarAssetClient::new(&env, &token_addr).mint(&member, &1_000_000);

        let contract_id = env.register_contract(None, InsurancePoolContract);
        let client = InsurancePoolContractClient::new(&env, &contract_id);
        client.initialize(&admin, &token_addr, &0);

        client.contribute(&member, &token_addr, &amount);

        let stats = client.get_pool_stats(&token_addr);
        assert_eq!(stats.total_balance, amount);
        assert_eq!(stats.total_contributions, amount);
        assert_eq!(token.balance(&contract_id), amount);
    }

    /// A paid claim must return funds to the member without leaking value.
    #[test]
    fn fuzz_pool_claim_payout_conserves_funds(
        contribution in arb_amount(),
        claim_bps in arb_claim_bps(),
    ) {
        let env = Env::default();
        env.mock_all_auths();

        let claim_amount = contribution * i128::from(claim_bps) / 10_000;

        let admin = Address::generate(&env);
        let member = Address::generate(&env);

        let token_id = env.register_stellar_asset_contract_v2(admin.clone());
        let token_addr = token_id.address();
        let token = TokenClient::new(&env, &token_addr);
        StellarAssetClient::new(&env, &token_addr).mint(&member, &1_000_000);

        let contract_id = env.register_contract(None, InsurancePoolContract);
        let client = InsurancePoolContractClient::new(&env, &contract_id);
        client.initialize(&admin, &token_addr, &0);
        client.grant_role(&admin, &Symbol::new(&env, ROLE_CLAIMS_MGR), &admin);

        client.contribute(&member, &token_addr, &contribution);
        let claim_id = Symbol::new(&env, "pf1");
        client.file_claim(&member, &claim_id, &claim_amount);
        client.approve_claim(&admin, &claim_id);
        client.pay_claim(&admin, &claim_id, &token_addr);

        let stats = client.get_pool_stats(&token_addr);
        assert_eq!(stats.total_claims_paid, claim_amount);
        assert_eq!(stats.total_balance, contribution - claim_amount);

        // Conservation: member + pool balances always equal the minted supply.
        assert_eq!(
            token.balance(&member) + token.balance(&contract_id),
            1_000_000
        );
    }
}
