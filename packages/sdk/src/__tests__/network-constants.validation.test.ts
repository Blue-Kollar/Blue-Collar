/**
 * Network and helper guards (issues #2094 and #2095).
 *
 *   - #2095: network names are validated, each network's endpoints match that
 *     network, and app/api source does not hardcode Stellar URLs or contract IDs.
 *   - #2094: the amount and address helpers have one implementation, which the
 *     app delegates to instead of keeping its own copy.
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import { describe, it, expect } from 'vitest';
import { STELLAR_NETWORKS, getStellarNetworkConfig, parseStellarNetwork } from '../constants.js';
import {
  explorerTxUrl,
  formatWalletAddress,
  formatXLM,
  formatXlmAmount,
} from '../utils/stellar.js';

const PACKAGES_DIR = fileURLToPath(new URL('../../../', import.meta.url));

describe('[#2095] parseStellarNetwork', () => {
  it('accepts testnet and mainnet case-insensitively, ignoring whitespace', () => {
    expect(parseStellarNetwork('TESTNET')).toBe('testnet');
    expect(parseStellarNetwork(' Mainnet ')).toBe('mainnet');
  });

  it('resolves missing or empty values to the default network', () => {
    expect(parseStellarNetwork(undefined)).toBe('testnet');
    expect(parseStellarNetwork(null)).toBe('testnet');
    expect(parseStellarNetwork('')).toBe('testnet');
    expect(parseStellarNetwork('', 'mainnet')).toBe('mainnet');
  });

  it('throws on a misspelt or unknown network instead of falling back', () => {
    expect(() => parseStellarNetwork('mianet')).toThrow(/Unsupported Stellar network "mianet"/);
    expect(() => parseStellarNetwork('public')).toThrow(/Unsupported Stellar network/);
  });

  it('getStellarNetworkConfig returns the validated network record', () => {
    expect(getStellarNetworkConfig('MAINNET')).toBe(STELLAR_NETWORKS.mainnet);
    expect(() => getStellarNetworkConfig('futurenet')).toThrow();
  });
});

describe('[#2095] per-network endpoint validation', () => {
  it('testnet endpoints point at testnet hosts and mainnet endpoints do not', () => {
    const testnet = STELLAR_NETWORKS.testnet;
    const mainnet = STELLAR_NETWORKS.mainnet;

    expect(testnet.horizonUrl).toContain('testnet');
    expect(testnet.sorobanRpcUrl).toContain('testnet');
    expect(testnet.explorerTxBase).toContain('/testnet/');

    expect(mainnet.horizonUrl).not.toContain('testnet');
    expect(mainnet.sorobanRpcUrl).not.toContain('testnet');
    expect(mainnet.explorerTxBase).toContain('/public/');
  });

  it('every network URL is https', () => {
    for (const [name, config] of Object.entries(STELLAR_NETWORKS)) {
      for (const url of [config.horizonUrl, config.sorobanRpcUrl, config.explorerTxBase]) {
        expect(url.startsWith('https://'), `${name}: ${url}`).toBe(true);
      }
    }
  });

  it('friendbot exists on testnet only', () => {
    expect(STELLAR_NETWORKS.testnet.friendbotUrl).not.toBeNull();
    expect(STELLAR_NETWORKS.mainnet.friendbotUrl).toBeNull();
  });

  it('testnet and mainnet passphrases are distinct', () => {
    expect(STELLAR_NETWORKS.testnet.passphrase).not.toBe(STELLAR_NETWORKS.mainnet.passphrase);
  });
});

describe('[#2095] no hardcoded Stellar URLs or contract IDs outside config modules', () => {
  // Modules that are allowed to contain the literals, because they are the
  // single place the app reads them from.
  const ALLOWED = new Set(['app/src/config/stellar.ts']);
  const URL_PATTERN =
    /https?:\/\/(?:horizon|soroban|friendbot)[\w.-]*\.stellar\.(?:org|gateway\.fm)|stellar\.expert\/explorer|sorobanrpc\.com/;
  const CONTRACT_ID_PATTERN = /['"]C[A-Z2-7]{55}['"]/;

  function sourceFiles(dir: string): string[] {
    const out: string[] = [];
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) {
        if (['node_modules', '__tests__', 'tests', 'e2e', 'dist'].includes(entry)) continue;
        out.push(...sourceFiles(full));
      } else if (/\.tsx?$/.test(entry) && !/\.(test|spec)\.tsx?$/.test(entry)) {
        out.push(full);
      }
    }
    return out;
  }

  it('app and api source read network endpoints from @bluecollar/sdk', () => {
    const offenders: string[] = [];
    for (const pkg of ['app', 'api']) {
      const src = join(PACKAGES_DIR, pkg, 'src');
      if (!existsSync(src)) continue;
      for (const file of sourceFiles(src)) {
        const rel = file.slice(PACKAGES_DIR.length).split('\\').join('/');
        if (ALLOWED.has(rel)) continue;
        const text = readFileSync(file, 'utf8');
        if (URL_PATTERN.test(text) || CONTRACT_ID_PATTERN.test(text)) offenders.push(rel);
      }
    }
    expect(
      offenders,
      'Hardcoded Stellar URL or contract ID; use @bluecollar/sdk/constants',
    ).toEqual([]);
  });
});

describe('[#2094] shared amount and address helpers', () => {
  it('formatWalletAddress keeps GABCD…WXYZ with defaults and honours options', () => {
    const addr = 'GABCDEFGHIJKLMNOPQRSTUVWXYZ234567ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    expect(formatWalletAddress(addr)).toBe('GABC…WXYZ');
    expect(formatWalletAddress(addr, { prefixLength: 6, suffixLength: 4 })).toBe('GABCDE…WXYZ');
  });

  it('never returns a longer string than the input', () => {
    for (let len = 0; len <= 12; len++) {
      const input = 'A'.repeat(len);
      expect(
        formatWalletAddress(input, { prefixLength: 6, suffixLength: 4 }).length,
      ).toBeLessThanOrEqual(Math.max(len, 0));
    }
  });

  it('formatXLM uses en-US by default and accepts a locale', () => {
    expect(formatXLM(12_345_000_000n)).toBe('1,234.5 XLM');
    expect(formatXLM(12_345_000_000n, 'de-DE')).toBe('1.234,5 XLM');
  });

  it('formatXlmAmount fixes decimals and falls back to the raw string', () => {
    expect(formatXlmAmount('12.5000000')).toBe('12.50');
    expect(formatXlmAmount('12.5000000', 4)).toBe('12.5000');
    expect(formatXlmAmount('not-a-number')).toBe('not-a-number');
  });

  it('explorerTxUrl builds the stellar.expert transaction link for each network', () => {
    expect(explorerTxUrl('abc', 'testnet')).toBe('https://stellar.expert/explorer/testnet/tx/abc');
    expect(explorerTxUrl('abc', 'mainnet')).toBe('https://stellar.expert/explorer/public/tx/abc');
  });
});
