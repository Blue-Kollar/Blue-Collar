use bluecollar_types::{extend_ttl, TTL_EXTEND_TO, TTL_THRESHOLD};
use soroban_sdk::{
    contract, contractimpl, contracttype,
    testutils::{storage::Persistent as _, Ledger as _},
    Env,
};

#[contract]
struct StorageFrame;

#[contractimpl]
impl StorageFrame {
    pub fn noop() {}
}

#[contracttype]
enum DataKey {
    Worker(u32),
    Review(u32),
}

#[test]
fn renewal_only_touches_the_requested_persistent_key() {
    let env = Env::default();
    env.ledger().set_min_persistent_entry_ttl(100);
    let contract = env.register(StorageFrame, ());
    env.as_contract(&contract, || {
        let store = env.storage().persistent();
        let worker = DataKey::Worker(1);
        let review = DataKey::Review(1);
        let missing = DataKey::Worker(2);
        store.set(&worker, &42_u32);
        store.set(&review, &7_u32);
        let initial = store.get_ttl(&review);
        assert!(initial < TTL_THRESHOLD);

        extend_ttl(&env, &missing);
        assert!(!store.has(&missing));
        assert_eq!(store.get_ttl(&worker), initial);

        extend_ttl(&env, &worker);
        assert_eq!(store.get_ttl(&worker), TTL_EXTEND_TO);
        assert_eq!(store.get::<_, u32>(&worker), Some(42));
        assert_eq!(store.get_ttl(&review), initial);
        assert_eq!(store.get::<_, u32>(&review), Some(7));
    });
}

#[test]
fn renewal_skips_entries_above_threshold_and_refreshes_below_it() {
    let env = Env::default();
    let contract = env.register(StorageFrame, ());
    let key = DataKey::Worker(1);
    env.as_contract(&contract, || {
        let store = env.storage().persistent();
        store.set(&key, &1_u32);
        store.extend_ttl(&key, TTL_THRESHOLD, TTL_THRESHOLD + 1);
        extend_ttl(&env, &key);
        assert_eq!(store.get_ttl(&key), TTL_THRESHOLD + 1);
    });

    env.ledger().with_mut(|ledger| ledger.sequence_number += 2);
    env.as_contract(&contract, || {
        let store = env.storage().persistent();
        assert_eq!(store.get_ttl(&key), TTL_THRESHOLD - 1);
        extend_ttl(&env, &key);
        assert_eq!(store.get_ttl(&key), TTL_EXTEND_TO);
    });
}
