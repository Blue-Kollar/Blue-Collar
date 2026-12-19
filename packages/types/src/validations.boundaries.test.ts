import { describe, expect, it } from 'vitest';
import {
  amountSchema,
  contactMessageSchema,
  emailSchema,
  isRequired,
  isValidEmail,
  isValidPassword,
  isValidPhone,
  isValidStellarAddress,
  matchSchema,
  passwordSchema,
  phoneField,
  stellarAddressSchema,
  validateAmount,
  validateAmountLegacy,
  validateContactMessage,
  validateContactMessageLegacy,
  validateEmail,
  validateEmailLegacy,
  validateEscrowForm,
  validateMatch,
  validateMatchLegacy,
  validateMaxLength,
  validateMinLength,
  validatePassword,
  validatePasswordLegacy,
  validatePhone,
  validateRequired,
  validateStellarAddress,
  validateStellarAddressLegacy,
  validateUserProfile,
} from './validations';

// Deterministic fixtures: no clocks, randomness, sleeps or network access.
const VALID_STELLAR_KEY = `G${'A'.repeat(55)}`; // 56 chars, base32 alphabet
const VALID_MATCH = {
  title: 'Plumbing job',
  description: 'Fix a leaking kitchen tap',
  amount: 10,
  stellarAddress: VALID_STELLAR_KEY,
};

// ── Boolean helpers ──────────────────────────────────────────────────────────

describe('isValidPassword boundaries', () => {
  it.each([
    ['', 8, false],
    ['1234567', 8, false],
    ['12345678', 8, true],
    ['abc', 3, true],
    ['ab', 3, false],
  ])('isValidPassword(%j, %i) → %s', (value, min, expected) => {
    expect(isValidPassword(value, min)).toBe(expected);
  });

  it('returns false for non-string runtime input', () => {
    expect(isValidPassword(12345678 as unknown as string)).toBe(false);
  });
});

describe('isRequired', () => {
  it.each([
    [undefined, false],
    [null, false],
    ['', false],
    ['   ', false],
    ['x', true],
    [[], false],
    [[1], true],
    [0, true],
    [false, true],
  ])('isRequired(%j) → %s', (value, expected) => {
    expect(isRequired(value)).toBe(expected);
  });
});

// ── Field-level imperative validators ────────────────────────────────────────

describe('validatePassword boundaries', () => {
  it.each([
    [undefined, 8, true, 'Password is required'],
    ['', 8, true, 'Password is required'],
    ['', 8, false, undefined],
    ['abcdefg', 8, true, 'Password must be at least 8 characters'],
    ['abcdefgh', 8, true, undefined],
    ['abc', 3, true, undefined],
    ['ab', 3, true, 'Password must be at least 3 characters'],
  ])('validatePassword(%j, %i, %s) → %s', (value, min, required, expected) => {
    expect(validatePassword(value, min, required)).toBe(expected);
  });

  it('documents that the imperative helper checks length only, unlike passwordSchema', () => {
    // Client helper: no character-class rules.
    expect(validatePassword('abcdefgh')).toBeUndefined();
    // Server schema: requires upper, lower and digit.
    expect(passwordSchema.safeParse('abcdefgh').success).toBe(false);
    expect(validatePasswordLegacy('abcdefgh')).toBe('Password must contain an uppercase letter');
  });
});

describe('validateEmail boundaries', () => {
  it.each([
    [undefined, true, 'Email is required'],
    ['', true, 'Email is required'],
    ['   ', true, 'Email is required'],
    ['', false, undefined],
    ['bad', true, 'Enter a valid email'],
    ['user@example.com', true, undefined],
    ['  user@example.com  ', true, undefined],
  ])('validateEmail(%j, %s) → %s', (value, required, expected) => {
    expect(validateEmail(value, required)).toBe(expected);
  });
});

describe('validateMinLength / validateMaxLength boundaries', () => {
  it.each([
    ['ab', 3, 'Name must be at least 3 characters'],
    ['abc', 3, undefined],
    ['  ab  ', 3, 'Name must be at least 3 characters'], // trimmed before counting
    [undefined, 1, 'Name must be at least 1 characters'],
  ])('validateMinLength(%j, %i) → %s', (value, min, expected) => {
    expect(validateMinLength(value, min, 'Name')).toBe(expected);
  });

  it('uses the default field name when none is given', () => {
    expect(validateMinLength('a', 2)).toBe('Field must be at least 2 characters');
  });

  it.each([
    ['a'.repeat(5), 5, undefined],
    ['a'.repeat(6), 5, 'Bio must be 5 characters or less'],
    [undefined, 5, undefined],
  ])('validateMaxLength(%j, %i) → %s', (value, max, expected) => {
    expect(validateMaxLength(value, max, 'Bio')).toBe(expected);
  });
});

describe('validateRequired', () => {
  it.each([
    [undefined, undefined, 'This field is required'],
    [null, 'Name', 'Name is required'],
    ['   ', 'Name', 'Name is required'],
    ['x', 'Name', undefined],
    [0, 'Count', undefined],
  ])('validateRequired(%j, %j) → %s', (value, fieldName, expected) => {
    expect(validateRequired(value, fieldName)).toBe(expected);
  });
});

describe('phone helpers', () => {
  it.each([
    ['1234567', true], // 7 chars: lower bound
    ['123456', false], // 6 chars: below bound
    ['1'.repeat(20), true], // 20 chars: upper bound
    ['1'.repeat(21), false], // 21 chars: above bound
    ['+1 (555) 123-4567', true],
    ['abc', false],
  ])('isValidPhone(%j) → %s', (value, expected) => {
    expect(isValidPhone(value)).toBe(expected);
  });

  it.each([
    [undefined, false, undefined],
    ['', false, undefined],
    ['', true, 'Phone number is required'],
    ['abc', false, 'Enter a valid phone number'],
    ['+1 (555) 123-4567', false, undefined],
  ])('validatePhone(%j, %s) → %s', (value, required, expected) => {
    expect(validatePhone(value, required)).toBe(expected);
  });

  it('client phone check agrees with phoneField on non-empty values', () => {
    for (const value of ['1234567', '123456', '1'.repeat(21), '+1 (555) 123-4567', 'abc']) {
      expect(phoneField.safeParse(value).success).toBe(isValidPhone(value));
    }
  });
});

describe('stellar address boundaries and parity', () => {
  it.each([
    [VALID_STELLAR_KEY, true],
    [`G${'A'.repeat(54)}`, false], // 55 chars: one short
    [`G${'A'.repeat(56)}`, false], // 57 chars: one long
    [`S${'A'.repeat(55)}`, false], // wrong prefix
    [`G${'a'.repeat(55)}`, false], // lowercase is outside [A-Z2-7]
    [`G${'0'.repeat(55)}`, false], // '0' is outside the base32 alphabet
    [`G${'2'.repeat(55)}`, true], // '2' is the lowest digit in the alphabet
    ['', false],
  ])('stellar key %j → %s on client and server', (value, expected) => {
    expect(isValidStellarAddress(value)).toBe(expected);
    expect(stellarAddressSchema.safeParse(value).success).toBe(expected);
    expect(validateStellarAddressLegacy(value) === null).toBe(expected);
  });

  it('reports the required message only when required', () => {
    expect(validateStellarAddress(undefined)).toBeUndefined();
    expect(validateStellarAddress(undefined, true)).toBe('Stellar address is required');
    expect(validateStellarAddress('bad')).toBe(
      'Must be a valid Stellar public key (starts with G)',
    );
    expect(validateStellarAddress(VALID_STELLAR_KEY)).toBeUndefined();
  });
});

describe('email parity between client helper and server schema', () => {
  it.each([
    ['user@example.com', true],
    ['a@b.co', true],
    ['user@example', false],
    ['user example.com', false],
    ['@example.com', false],
    ['', false],
  ])('%j → %s on client and server', (value, expected) => {
    expect(isValidEmail(value)).toBe(expected);
    expect(emailSchema.safeParse(value).success).toBe(expected);
    expect(validateEmailLegacy(value) === null).toBe(expected);
  });
});

describe('amount boundaries and parity', () => {
  it.each([
    ['0', 'Amount must be greater than 0'],
    ['-1', 'Amount must be greater than 0'],
    ['0.0000001', undefined],
    ['999999999.999', undefined],
    ['1000000000', 'Amount exceeds maximum allowed value'], // exclusive upper bound
    ['abc', 'Amount must be a valid number'],
  ])('amountSchema(%j) → %s', (value, expectedMessage) => {
    const result = amountSchema.safeParse(value);
    if (expectedMessage === undefined) {
      expect(result.success).toBe(true);
    } else {
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues.map((issue) => issue.message)).toContain(expectedMessage);
      }
    }
  });

  it.each([
    [undefined, 'Amount is required'],
    ['', 'Amount is required'],
    ['abc', 'Amount must be a valid number'],
    ['0', 'Amount must be greater than 0'],
    ['0.01', undefined],
  ])('validateAmount(%j) → %s', (value, expected) => {
    expect(validateAmount(value)).toBe(expected);
  });

  it('respects a custom minimum and field name', () => {
    expect(validateAmount(5, 5)).toBe('Amount must be greater than 5');
    expect(validateAmount('5.01', 5)).toBeUndefined();
    expect(validateAmount('0', 0, 'Price')).toBe('Price must be greater than 0');
  });

  it.each([
    ['0.5', true],
    ['1', true],
    ['0', false],
    ['-3', false],
    ['abc', false],
    ['', false],
  ])('client and server agree on amount %j → %s', (value, expected) => {
    expect(amountSchema.safeParse(value).success).toBe(expected);
    expect(validateAmountLegacy(value) === null).toBe(expected);
    expect(validateAmount(value) === undefined).toBe(expected);
  });
});

// ── Form-level validators ────────────────────────────────────────────────────

describe('match validation', () => {
  it.each([
    ['a', 'a', undefined],
    ['a', 'b', 'Fields do not match'],
  ])('validateMatch(%j, %j) → %s', (a, b, expected) => {
    expect(validateMatch(a, b)).toBe(expected);
  });

  it('uses a custom message when provided', () => {
    expect(validateMatch('a', 'b', 'Passwords differ')).toBe('Passwords differ');
  });

  it('client match errors agree with matchSchema on a valid match', () => {
    expect(matchSchema.safeParse(VALID_MATCH).success).toBe(true);
    expect(validateMatchLegacy(VALID_MATCH)).toEqual({});
  });

  it.each([
    [{ ...VALID_MATCH, title: '' }, 'title', 'Title is required'],
    [{ ...VALID_MATCH, title: 'ab' }, 'title', 'Title must be at least 3 characters'],
    [{ ...VALID_MATCH, description: '' }, 'description', 'Description is required'],
    [{ ...VALID_MATCH, amount: 0 }, 'amount', 'Amount must be greater than 0'],
    [{ ...VALID_MATCH, stellarAddress: 'bad' }, 'stellarAddress', 'Invalid Stellar address'],
  ])('client reports %j on field %s as %s', (input, field, message) => {
    expect(matchSchema.safeParse(input).success).toBe(false);
    expect(validateMatchLegacy(input)[field as keyof typeof VALID_MATCH]).toBe(message);
  });
});

describe('contact message boundaries and parity', () => {
  it.each([
    ['', 'Message cannot be empty'],
    ['   ', 'Message cannot be empty'],
    ['x'.repeat(9), 'Message must be at least 10 characters'],
    ['x'.repeat(10), undefined],
    ['x'.repeat(1000), undefined],
    ['x'.repeat(1001), 'Message must be 1000 characters or less'],
  ])('validateContactMessage(%j) → %s', (message, expected) => {
    const result = validateContactMessage(message);
    expect(result.error).toBe(expected);
    expect(result.isValid).toBe(expected === undefined);
  });

  it('honours custom min and max bounds', () => {
    expect(validateContactMessage('abc', 3, 3).isValid).toBe(true);
    expect(validateContactMessage('abcd', 3, 3).error).toBe('Message must be 3 characters or less');
  });

  it('client and server agree on a valid contact message', () => {
    const input = {
      name: 'Ada',
      email: 'ada@example.com',
      message: 'Hello, I need help with a job.',
    };
    expect(contactMessageSchema.safeParse(input).success).toBe(true);
    expect(validateContactMessageLegacy(input)).toEqual({});
    expect(validateContactMessage(input.message).isValid).toBe(true);
  });

  it('client and server agree on an invalid contact message', () => {
    const input = { name: 'Ada', email: 'ada@example.com', message: 'short' };
    expect(contactMessageSchema.safeParse(input).success).toBe(false);
    expect(validateContactMessageLegacy(input)).toEqual({
      message: 'Message must be at least 10 characters',
    });
    expect(validateContactMessage(input.message).isValid).toBe(false);
  });

  it('reports every missing field in the legacy map', () => {
    expect(Object.keys(validateContactMessageLegacy({})).sort()).toEqual([
      'email',
      'message',
      'name',
    ]);
  });
});

describe('user profile and escrow form validators', () => {
  it('reports every missing profile field', () => {
    expect(validateUserProfile({})).toEqual({
      firstName: 'First name is required',
      lastName: 'Last name is required',
      email: 'Email is required',
    });
  });

  it('accepts a complete profile', () => {
    expect(
      validateUserProfile({ firstName: 'Ada', lastName: 'Lovelace', email: 'ada@example.com' }),
    ).toEqual({});
  });

  it('rejects a malformed profile email', () => {
    expect(
      validateUserProfile({ firstName: 'Ada', lastName: 'Lovelace', email: 'bad' }).email,
    ).toBe('Enter a valid email');
  });

  it('reports every missing escrow field', () => {
    expect(validateEscrowForm({})).toEqual({
      amount: 'Amount is required',
      counterparty: 'Counterparty address is required',
      terms: 'Terms is required',
    });
  });

  it('rejects a zero escrow amount at the boundary', () => {
    expect(
      validateEscrowForm({ amount: '0', counterparty: VALID_STELLAR_KEY, terms: 'Net 30' }),
    ).toEqual({ amount: 'Amount must be greater than 0' });
  });

  it('accepts a minimal valid escrow form', () => {
    expect(
      validateEscrowForm({ amount: '0.01', counterparty: VALID_STELLAR_KEY, terms: 'Net 30' }),
    ).toEqual({});
  });
});
