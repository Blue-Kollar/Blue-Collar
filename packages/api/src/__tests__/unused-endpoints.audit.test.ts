/**
 * Unused API endpoint audit — issue #2027.
 *
 * Compares every literal route declared in src/routes with the client packages
 * (app, mobile, sdk, types). An endpoint whose last static path segment does not
 * appear in any client source must be listed in REVIEWED_UNUSED below with a reason.
 *
 * This keeps the HTTP contract backwards compatible: nothing is deleted by this
 * test. Removing a reviewed endpoint means: deprecate it, drop it from the list
 * here, note it in packages/api/CHANGELOG.md, and only then delete the route.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const apiRoot = path.resolve(here, '../..');
const repoRoot = path.resolve(apiRoot, '../..');
const routesDir = path.join(apiRoot, 'src/routes');

/** Reviewed endpoints that no client package references. Reason required for each. */
const REVIEWED_UNUSED: Record<string, string> = {
  '/2fa': 'DELETE 2FA: used by integrators/API clients outside this monorepo',
  '/2fa/verify-backup': 'backup-code login: reachable by API clients, not yet in apps',
  '/2fa/backup-codes/regenerate': 'backup-code regeneration: no client UI yet',
  '/dispatch': 'internal multi-channel notification dispatch, service-to-service',
  '/:id/register-on-chain': 'curator on-chain flow driven by scripts/admin tooling',
  '/:id/reward': 'admin referral reward operation, no UI yet',
  '/:id/verifications': 'verification listing, admin tooling only',
  '/:notificationId/delivery-log': 'delivery diagnostics for support tooling',
  '/analytics/response-times': 'analytics dashboard consumer outside this repo',
  '/build-tx': 'Stellar transaction builder for external wallets',
  '/devices/revoke-others': 'session management, candidate for deprecation',
  '/insurance/reminders': 'scheduled trigger invoked by cron, not by clients',
  '/leaderboard': 'public leaderboard, planned UI',
  '/metrics/timeseries': 'metrics consumer outside this repo',
  '/search/advanced': 'advanced search, planned UI',
  '/testnet-fund': 'testnet-only faucet',
  '/unsubscribe-reminders': 'email link target, hit from mail clients',
  '/webhook': 'Stripe webhook receiver, called by Stripe',
  '/worker-registrations/:contractId/:ownerAddress': 'on-chain indexer callback',
  '/workers/:id/response-stats': 'response-time stats, candidate for deprecation',
  '/workers/bulk-delete': 'admin bulk delete: clients do not call it, candidate for deprecation',
  '/workers/bulk-toggle': 'admin bulk toggle: clients do not call it, candidate for deprecation',
};

function listSources(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === 'dist') continue;
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...listSources(full));
    else if (/\.(ts|tsx|js|jsx)$/.test(entry) && !/\.test\./.test(entry)) out.push(full);
  }
  return out;
}

const clientText = ['app', 'mobile', 'sdk', 'types']
  .flatMap((pkg) => listSources(path.join(repoRoot, 'packages', pkg, 'src')))
  .map((f) => readFileSync(f, 'utf8'))
  .join('\n');

const routeLiterals = new Set<string>();
for (const file of readdirSync(routesDir).filter(
  (f) => f.endsWith('.ts') && !f.includes('.test.'),
)) {
  const src = readFileSync(path.join(routesDir, file), 'utf8');
  for (const m of src.matchAll(/router\.(?:get|post|put|patch|delete)\('([^']*)'/g)) {
    routeLiterals.add(m[1]!);
  }
}

function lastStaticSegment(route: string): string | null {
  const segs = route.split('/').filter((s) => s && !s.startsWith(':'));
  return segs.length ? segs[segs.length - 1]! : null;
}

const unused = [...routeLiterals].filter((route) => {
  const seg = lastStaticSegment(route);
  return seg !== null && !clientText.includes(seg);
});

describe('unused endpoint audit', () => {
  it('finds the route literals and client sources to compare', () => {
    expect(routeLiterals.size).toBeGreaterThan(0);
    expect(clientText.length).toBeGreaterThan(0);
  });

  it('every endpoint unused by clients has been reviewed', () => {
    const unreviewed = unused.filter((r) => !(r in REVIEWED_UNUSED));
    expect(unreviewed, `unreviewed unused endpoints:\n${unreviewed.join('\n')}`).toEqual([]);
  });

  it('every reviewed endpoint still exists (stale entries are removed)', () => {
    const stale = Object.keys(REVIEWED_UNUSED).filter((r) => !routeLiterals.has(r));
    expect(stale, `stale reviewed entries:\n${stale.join('\n')}`).toEqual([]);
  });

  it('every reviewed entry documents a reason', () => {
    for (const [route, reason] of Object.entries(REVIEWED_UNUSED)) {
      expect(reason.trim().length, route).toBeGreaterThan(0);
    }
  });
});
