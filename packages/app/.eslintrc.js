/**
 * ESLint 8 legacy config for packages/app (Next.js).
 *
 * Shared baseline rules come from /eslint-base-rules.js (#1289).
 * Deprecation detection (#1688) comes from the same file.
 * This file only contains app-specific overrides on top of the shared set.
 *
 * NOTE: When this package is upgraded to ESLint 9 flat config, convert to
 * eslint.config.js and extend the shared preset directly.
 */

'use strict';

const {
  tsRules,
  baseRules,
  productionOnlyRules,
  filenameRules,
  deprecationRules,
  pathAliasRules,
  complexityRules,
  importRules,
} = require('../../eslint-base-rules.js');

/** @type {import('eslint').Linter.Config} */
module.exports = {
  extends: ['next/core-web-vitals', 'next/typescript'],
  // i18next plugin removed: no i18next rules are enabled in this package yet
  // (i18nRules is not spread below) and the plugin was never installed.
  plugins: ['unicorn'],
  parserOptions: {
    // Required by @typescript-eslint/no-deprecated (#1688).
    project: './tsconfig.json',
    tsconfigRootDir: __dirname,
  },
  rules: {
    // ── Shared baseline ────────────────────────────────────────────────────
    ...tsRules,
    ...baseRules,
    ...productionOnlyRules,
    // Disallow all console usage (#1798). The logger module is the single
    // sanctioned place for console output; see the override below.
    'no-console': 'error',
    ...filenameRules,
    ...pathAliasRules,
    ...importRules,

    // ── Deprecation detection (#1688) ──────────────────────────────────────
    ...deprecationRules,

    // ── File and function size limits (#2098) ──────────────────────────────
    ...complexityRules,

    // ── Type safety (#1795) ────────────────────────────────────────────────
    // Disallow explicit `any` in app components; use the types package
    // instead of ad-hoc `any` annotations.
    '@typescript-eslint/no-explicit-any': 'error',

    // ── Consistent type definitions (#1895) ────────────────────────────────
    '@typescript-eslint/consistent-type-definitions': ['error', 'interface'],

    // ── App-specific rules ─────────────────────────────────────────────────
    'jsx-a11y/control-has-associated-label': 'warn',
  },
  overrides: [
    {
      // The logger is the single sanctioned console sink in this package (#2090).
      files: ['src/lib/logger.ts'],
      rules: { 'no-console': 'off' },
    },
    {
      // Test files: `any` in mocks and fixtures is a warning (same convention as
      // packages/sdk and packages/types); application code must not use `any`.
      files: ['**/__tests__/**/*.{ts,tsx}', '**/*.test.{ts,tsx}', 'e2e/**/*.{ts,tsx}'],
      rules: {
        '@typescript-eslint/no-explicit-any': 'warn',
      },
    },
  ],
};
