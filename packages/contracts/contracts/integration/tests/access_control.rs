//! Both contracts must request the same signer for each role mutation.
mod common;

use bluecollar_types::ContractError;
use soroban_sdk::{testutils::Address as _, Address, Env, Symbol};

fn assert_signer(env: &Env, expected: &Address) {
    let auths = env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(&auths[0].0, expected);
}

// The two generated clients expose the same role API but have distinct types.
macro_rules! check_pauser {
    ($client:ident, $env:ident, $admin:ident, $pauser:ident) => {{
        let role = Symbol::new(&$env, "pauser");
        $client.grant_role(&$admin, &role, &$pauser);
        assert_signer(&$env, &$admin);

        $client.pause(&$pauser);
        assert_signer(&$env, &$pauser);
        assert!($client.is_paused());
        assert_eq!(
            $client.try_revoke_role(&$admin, &role, &$pauser),
            Err(Ok(ContractError::ContractIsPaused))
        );
        assert!($client.has_role(&role, &$pauser));

        $client.unpause(&$pauser);
        assert_signer(&$env, &$pauser);
        $client.revoke_role(&$admin, &role, &$pauser);
        assert_signer(&$env, &$admin);
        assert_eq!($client.try_pause(&$pauser), Err(Ok(ContractError::MissingRole)));
        assert!(!$client.is_paused());
    }};
}

#[test]
fn market_and_registry_enforce_pauser_authorization_independently() {
    let env = Env::default();
    env.mock_all_auths();
    let admin = Address::generate(&env);
    let pauser = Address::generate(&env);
    let market = common::deploy_market(&env, &admin, 100, &admin);
    let registry = common::deploy_registry(&env, &admin);

    check_pauser!(market, env, admin, pauser);
    check_pauser!(registry, env, admin, pauser);
}
