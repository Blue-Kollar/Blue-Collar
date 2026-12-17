use bluecollar_access_control as access;
use bluecollar_types::ContractError;
use soroban_sdk::{contract, contractimpl, testutils::Address as _, Address, Env, Symbol};

#[contract]
struct Guarded;

#[contractimpl]
impl Guarded {
    pub fn pause(env: Env, caller: Address) -> Result<(), ContractError> {
        access::require_role(&env, &Symbol::new(&env, access::ROLE_PAUSER), &caller)?;
        access::set_paused(&env, true);
        Ok(())
    }
}

#[test]
fn membership_alone_cannot_authorize_a_mutation() {
    let env = Env::default();
    let id = env.register(Guarded, ());
    let client = GuardedClient::new(&env, &id);
    let member = Address::generate(&env);
    env.as_contract(&id, || {
        access::grant_role(&env, &Symbol::new(&env, "pauser"), &member);
    });

    assert!(matches!(client.try_pause(&member), Err(Err(_))));
    env.as_contract(&id, || assert_eq!(access::require_not_paused(&env), Ok(())));

    env.mock_all_auths();
    client.pause(&member);
    assert_eq!(env.auths()[0].0, member);
    env.as_contract(&id, || {
        assert_eq!(
            access::require_not_paused(&env),
            Err(ContractError::ContractIsPaused)
        );
    });
}
