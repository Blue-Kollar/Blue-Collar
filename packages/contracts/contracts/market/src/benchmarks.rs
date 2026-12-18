//! # Market Contract — Benchmark Harness
//!
//! Measures CPU instruction cost and memory byte cost for the key
//! operations in the Market contract using the Soroban test environment's
//! built-in budget.
//!
//! ## Budget Bounds (issue #2049)
//!
//! Each benchmark asserts that the measured cost stays within the documented
//! upper bound.  Tighten the bounds as optimisations land; never raise them
//! without a corresponding issue explaining the regression.
//!
//! | Operation                              | CPU (instructions) | Memory (bytes) |
//! |----------------------------------------|--------------------|----------------|
//! | `tip`                                  | 2_000_000          | 300_000        |
//! | `create_escrow`                        | 2_000_000          | 300_000        |
//! | `release_escrow`                       | 3_000_000          | 400_000        |
//! | `cancel_escrow`                        | 2_500_000          | 350_000        |
//! | `create_multisig_escrow` (2-of-2)      | 2_500_000          | 400_000        |
//! | `approve_multisig_release` (1-of-1)    | 3_000_000          | 400_000        |
//! | `request_multisig_arbitration` (fee=0) | 3_000_000          | 450_000        |
//!
//! Run with:
//! ```
//! cd packages/contracts
//! cargo test -p bluecollar-market benchmarks -- --nocapture
//! ```

#[cfg(test)]
mod benchmarks {
    extern crate std;

    use crate::MarketContract;
    use bluecollar_types::test_utils::{deploy_token, mocked_env, set_time};
    use soroban_sdk::{testutils::Address as _, Address, Env, Symbol};

    /// Shared test harness for all market benchmarks.
    struct BenchEnv {
        env: Env,
        contract_id: Address,
        admin: Address,
        payer: Address,
        worker: Address,
        token_addr: Address,
    }

    impl BenchEnv {
        fn new() -> Self {
            let env = mocked_env();

            let admin = Address::generate(&env);
            let payer = Address::generate(&env);
            let worker = Address::generate(&env);

            let contract_id = env.register_contract(None, MarketContract);
            crate::MarketContractClient::new(&env, &contract_id).initialize(&admin, &100, &admin);

            // Generous balance for the payer, and tokens for the contract so it
            // can pay out escrow releases.
            let token_addr = deploy_token(
                &env,
                &admin,
                &[(&payer, 100_000_000), (&contract_id, 100_000_000)],
            );

            BenchEnv {
                env,
                contract_id,
                admin,
                payer,
                worker,
                token_addr,
            }
        }

        fn client(&self) -> crate::MarketContractClient<'_> {
            crate::MarketContractClient::new(&self.env, &self.contract_id)
        }

        fn set_time(&self, ts: u64) {
            set_time(&self.env, ts);
        }
    }

    // -------------------------------------------------------------------------
    // Benchmark: tip
    // -------------------------------------------------------------------------

    #[test]
    fn bench_tip() {
        let b = BenchEnv::new();

        // Reset budget so only the tip call is measured.
        b.env.budget().reset_unlimited();

        b.client()
            .tip(&b.payer, &b.worker, &b.token_addr, &1_000_000);

        let cpu = b.env.budget().cpu_instruction_cost();
        let mem = b.env.budget().memory_bytes_cost();

        std::println!(
            "[BENCH] market::tip  cpu={} instructions  mem={} bytes",
            cpu,
            mem
        );

        assert!(
            cpu <= 2_000_000,
            "market::tip CPU regression: {} > 2_000_000",
            cpu
        );
        assert!(
            mem <= 300_000,
            "market::tip memory regression: {} > 300_000",
            mem
        );
    }

    // -------------------------------------------------------------------------
    // Benchmark: create_escrow
    // -------------------------------------------------------------------------

    #[test]
    fn bench_create_escrow() {
        let b = BenchEnv::new();
        let id = Symbol::new(&b.env, "esc1");

        b.env.budget().reset_unlimited();

        b.client().create_escrow(
            &id,
            &b.payer,
            &b.worker,
            &b.token_addr,
            &1_000_000,
            &9_999_999,
        );

        let cpu = b.env.budget().cpu_instruction_cost();
        let mem = b.env.budget().memory_bytes_cost();

        std::println!(
            "[BENCH] market::create_escrow  cpu={} instructions  mem={} bytes",
            cpu,
            mem
        );

        assert!(
            cpu <= 2_000_000,
            "market::create_escrow CPU regression: {} > 2_000_000",
            cpu
        );
        assert!(
            mem <= 300_000,
            "market::create_escrow memory regression: {} > 300_000",
            mem
        );
    }

    // -------------------------------------------------------------------------
    // Benchmark: release_escrow
    // -------------------------------------------------------------------------

    #[test]
    fn bench_release_escrow() {
        let b = BenchEnv::new();
        let id = Symbol::new(&b.env, "esc2");

        // Setup: create the escrow first (not measured).
        b.client().create_escrow(
            &id,
            &b.payer,
            &b.worker,
            &b.token_addr,
            &1_000_000,
            &9_999_999,
        );

        // Now measure release only.
        b.env.budget().reset_unlimited();

        b.client().release_escrow(&id, &b.payer);

        let cpu = b.env.budget().cpu_instruction_cost();
        let mem = b.env.budget().memory_bytes_cost();

        std::println!(
            "[BENCH] market::release_escrow  cpu={} instructions  mem={} bytes",
            cpu,
            mem
        );

        assert!(
            cpu <= 3_000_000,
            "market::release_escrow CPU regression: {} > 3_000_000",
            cpu
        );
        assert!(
            mem <= 400_000,
            "market::release_escrow memory regression: {} > 400_000",
            mem
        );
    }

    // -------------------------------------------------------------------------
    // Benchmark: cancel_escrow (after expiry)
    // -------------------------------------------------------------------------

    #[test]
    fn bench_cancel_escrow() {
        let b = BenchEnv::new();
        let id = Symbol::new(&b.env, "esc3");

        b.set_time(1000);
        b.client()
            .create_escrow(&id, &b.payer, &b.worker, &b.token_addr, &1_000_000, &2000);

        b.set_time(3000);
        b.env.budget().reset_unlimited();

        b.client().cancel_escrow(&id, &b.payer);

        let cpu = b.env.budget().cpu_instruction_cost();
        let mem = b.env.budget().memory_bytes_cost();

        std::println!(
            "[BENCH] market::cancel_escrow  cpu={} instructions  mem={} bytes",
            cpu,
            mem
        );

        assert!(
            cpu <= 2_500_000,
            "market::cancel_escrow CPU regression: {} > 2_500_000",
            cpu
        );
        assert!(
            mem <= 350_000,
            "market::cancel_escrow memory regression: {} > 350_000",
            mem
        );
    }

    // -------------------------------------------------------------------------
    // Benchmark: create_multisig_escrow (2-of-2)
    // -------------------------------------------------------------------------

    #[test]
    fn bench_create_multisig_escrow() {
        let b = BenchEnv::new();
        let id = Symbol::new(&b.env, "ms1");
        let s1 = Address::generate(&b.env);
        let s2 = Address::generate(&b.env);
        let signers = soroban_sdk::vec![&b.env, s1, s2];

        b.env.budget().reset_unlimited();

        b.client().create_multisig_escrow(
            &id,
            &b.payer,
            &b.worker,
            &b.token_addr,
            &1_000_000,
            &9_999_999,
            &signers,
            &2,
        );

        let cpu = b.env.budget().cpu_instruction_cost();
        let mem = b.env.budget().memory_bytes_cost();

        std::println!(
            "[BENCH] market::create_multisig_escrow(2-of-2)  cpu={} instructions  mem={} bytes",
            cpu,
            mem
        );

        assert!(
            cpu <= 2_500_000,
            "market::create_multisig_escrow CPU regression: {} > 2_500_000",
            cpu
        );
        assert!(
            mem <= 400_000,
            "market::create_multisig_escrow memory regression: {} > 400_000",
            mem
        );
    }

    // -------------------------------------------------------------------------
    // Benchmark: approve_multisig_release (final approval that triggers transfer)
    // -------------------------------------------------------------------------

    #[test]
    fn bench_approve_multisig_release_final() {
        let b = BenchEnv::new();
        let id = Symbol::new(&b.env, "ms2");
        let s1 = Address::generate(&b.env);
        let signers = soroban_sdk::vec![&b.env, s1.clone()];

        b.client().create_multisig_escrow(
            &id,
            &b.payer,
            &b.worker,
            &b.token_addr,
            &1_000_000,
            &9_999_999,
            &signers,
            &1,
        );

        // Single approval = threshold met = fund transfer happens.
        b.env.budget().reset_unlimited();

        b.client().approve_multisig_release(&id, &s1);

        let cpu = b.env.budget().cpu_instruction_cost();
        let mem = b.env.budget().memory_bytes_cost();

        std::println!(
            "[BENCH] market::approve_multisig_release(1-of-1, transfers)  cpu={} instructions  mem={} bytes",
            cpu, mem
        );

        assert!(
            cpu <= 3_000_000,
            "market::approve_multisig_release CPU regression: {} > 3_000_000",
            cpu
        );
        assert!(
            mem <= 400_000,
            "market::approve_multisig_release memory regression: {} > 400_000",
            mem
        );
    }

    // -------------------------------------------------------------------------
    // Benchmark: request_multisig_arbitration (issue #1433 storage footprint)
    //
    // Fee is 0 so the measurement isolates the storage reads/writes of the
    // request path rather than the arbitration-fee token transfer.
    // -------------------------------------------------------------------------

    #[test]
    fn bench_request_multisig_arbitration() {
        let b = BenchEnv::new();
        let id = Symbol::new(&b.env, "ms3");
        let s1 = Address::generate(&b.env);
        let signers = soroban_sdk::vec![&b.env, s1.clone()];
        let arbitrator = Address::generate(&b.env);

        b.client().create_multisig_escrow(
            &id,
            &b.payer,
            &b.worker,
            &b.token_addr,
            &1_000_000,
            &9_999_999,
            &signers,
            &1,
        );
        b.client().add_arbitrator(&arbitrator);

        b.env.budget().reset_unlimited();

        b.client()
            .request_multisig_arbitration(&id, &b.payer, &arbitrator, &0);

        let cpu = b.env.budget().cpu_instruction_cost();
        let mem = b.env.budget().memory_bytes_cost();

        std::println!(
            "[BENCH] market::request_multisig_arbitration (fee=0)  cpu={} instructions  mem={} bytes",
            cpu, mem
        );

        assert!(
            cpu <= 3_000_000,
            "market::request_multisig_arbitration CPU regression: {} > 3_000_000",
            cpu
        );
        assert!(
            mem <= 450_000,
            "market::request_multisig_arbitration memory regression: {} > 450_000",
            mem
        );
    }
}
