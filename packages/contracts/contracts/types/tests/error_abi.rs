//! Published Soroban error codes, including the legacy aliases in ERROR_AUDIT.md.
use bluecollar_types::ContractError;
use soroban_sdk::Error;

#[test]
fn published_errors_keep_their_wire_codes_in_both_directions() {
    use ContractError::*;

    // Keep these literal codes independent of the enum discriminants.
    let published = [
        (NotInitialized, 1),
        (MissingRole, 2),
        (EscrowNotFound, 3),
        (AlreadyInitialized, 4),
        (NotAuthorized, 5),
        (Unauthorized, 6),
        (UnauthorizedCaller, 7),
        (NotAdmin, 8),
        (NotAParty, 9),
        (NotASigner, 10),
        (NotAnArbitrator, 11),
        (PaymentNotFound, 12),
        (WorkerNotFound, 13),
        (DisputeNotFound, 14),
        (ArbitrationNotFound, 15),
        (JobNotFound, 16),
        (BadgeNotFound, 17),
        (CertificationNotFound, 18),
        (ClaimNotFound, 19),
        (DelegateNotFound, 20),
        (SkillNotFound, 21),
        (AlreadyExists, 22),
        (EscrowAlreadyExists, 23),
        (JobAlreadyExists, 24),
        (DisputeIdAlreadyExists, 25),
        (MultiSigEscrowAlreadyExists, 26),
        (CertificationAlreadyExists, 27),
        (AlreadyApproved, 28),
        (InvalidStatus, 29),
        (AlreadyReleased, 30),
        (AlreadyCancelled, 31),
        (AlreadyResolved, 32),
        (EscrowFinalized, 33),
        (EscrowNotActive, 34),
        (EscrowCancelled, 35),
        (EscrowNotDisputed, 36),
        (JobNotOpen, 37),
        (JobNotAssigned, 38),
        (PaymentNotLocked, 39),
        (DisputeNotOpenOrInEvidence, 40),
        (NotDecidedYet, 41),
        (NotDecidable, 42),
        (ArbitrationAlreadyRequested, 43),
        (EscrowNotYetExpired, 44),
        (ExpiryMustBeInFuture, 45),
        (CertificationExpired, 46),
        (InvalidExpiry, 47),
        (AmountMustBePositive, 48),
        (AmountMustBePositiveAlt, 49),
        (NoActiveStake, 50),
        (NoFeesToDistribute, 51),
        (RatingOutOfRange, 52),
        (ScoreOutOfRange, 53),
        (InvalidSubscriptionTier, 54),
        (BatchTooLarge, 55),
        (NoFeeRecipientsConfigured, 56),
        (FeeBpsExceedsMaximum, 57),
        (PremiumExceedsMaximum, 58),
        (InvalidFeeSplit, 59),
        (ContractIsPaused, 60),
        (UnstakeAlreadyRequested, 61),
        (UnstakeNotRequested, 62),
        (WrongSchemaVersion, 63),
        (InvalidThreshold, 64),
        (InvalidArbitrator, 65),
        (AccountDoesNotHoldRole, 66),
        (MultiSigEscrowNotFound, 67),
        (SplitBpsOutOfRange, 68),
        (ClaimNotPending, 69),
        (ClaimNotApproved, 70),
        (PoolStatsNotFound, 71),
        (BadgeAlreadyAwarded, 72),
        (UpgradeAlreadyPending, 73),
        (NoPendingUpgrade, 74),
        (TimelockNotExpired, 75),
        (CallerIsNotCurator, 76),
        (UnknownCategory, 77),
        (MismatchedInputLengths, 78),
        (CooldownNotElapsed, 79),
        (ArithmeticOverflow, 80),
        (InsufficientBalance, 81),
        (InvalidAddress, 82),
    ];

    for (variant, code) in published {
        let wire = Error::from_contract_error(code);
        assert_eq!(Error::from(variant), wire, "encoding {variant:?}");
        assert_eq!(ContractError::try_from(wire), Ok(variant), "decoding {code}");
    }
}

#[test]
fn unassigned_codes_do_not_decode_as_known_errors() {
    for code in [0, u32::MAX] {
        assert!(ContractError::try_from(Error::from_contract_error(code)).is_err());
    }
}
