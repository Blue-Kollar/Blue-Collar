//! Property-based fuzz tests for the fee distribution contract (issue #2053).
//!
//! Fund-handling invariant: the distributed shares sum exactly to the collected
//! amount — truncation dust is credited to the first recipient, so no stroop is
//! stranded in the collection or paid out twice.

use proptest::prelude::*;
use soroban_sdk::{
    testutils::Address as _,
    token::{Client as TokenClient, StellarAssetClient},
    Address, Env, Symbol, Vec,
};

use bluecollar_fee_distribution::{
    FeeDistributionContract, FeeDistributionContractClient, FeeRecipient, MAX_FEE_BPS,
    ROLE_FEE_MANAGER,
};

/// Generate a random positive fee amount (1 to 1_000_000).
fn arb_amount() -> impl Strategy<Value = i128> {
    (1i128..=1_000_000i128).prop_map(|v| v)
}

/// Generate the first recipient's share; the second gets the complement.
fn arb_first_bps() -> impl Strategy<Value = u32> {
    (0u32..=MAX_FEE_BPS).prop_map(|v| v)
}

proptest! {
    /// Collected fees must be paid out exactly, with zero contract remainder.
    #[test]
    fn fuzz_fee_split_is_exact(
        amount in arb_amount(),
        first_bps in arb_first_bps(),
    ) {
        let env = Env::default();
        env.mock_all_auths();

        let second_bps = MAX_FEE_BPS - first_bps;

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

        // The contract pulls the fee with `transfer_from`, so the payer must approve it.
        token.approve(&payer, &contract_id, &amount, &200_000);
        client.collect_fees(&payer, &token_addr, &amount);
        let collection = client.get_fee_collection(&token_addr);
        assert_eq!(collection.total_amount, amount);

        client.distribute_fees(&admin, &token_addr);

        assert_eq!(token.balance(&first) + token.balance(&second), amount);
        assert_eq!(token.balance(&contract_id), 0);

        let collection = client.get_fee_collection(&token_addr);
        assert_eq!(collection.distributed_amount, amount);
    }
}
