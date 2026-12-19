/**
 * Guard against local copies of shared DTO / response types (issue #2092).
 *
 * Every type exported from the shared domain modules in packages/types/src is
 * the single source of truth. Re-declaring one of those names with `export
 * interface` / `export type` in another package re-creates the drift this
 * package was created to stop.
 *
 * If a local declaration is genuinely a different concept that happens to
 * share a name, add it to EXCEPTIONS with the reason. Do not add entries just
 * to silence a copy that should import from @bluecollar/types.
 */

import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { URL, fileURLToPath } from 'node:url';

const TYPES_SRC = fileURLToPath(new URL('..', import.meta.url));
const PACKAGES_DIR = fileURLToPath(new URL('../../../', import.meta.url));

/** Domain modules whose exported type names are canonical. */
const DOMAIN_MODULES = [
  'api-envelope.ts',
  'auth.ts',
  'workers.ts',
  'reviews.ts',
  'sdk.ts',
  'notifications.ts',
  'jobs.ts',
  'bookings.ts',
  'payments.ts',
  'messaging.ts',
  'analytics.ts',
  'audit.ts',
];

/** Packages that must not re-declare shared names. */
const SCANNED_PACKAGES = ['app', 'api', 'mobile', 'sdk'];

/**
 * Justified exceptions: a local declaration that shares a name with a shared
 * type but models something else. Keyed by package-relative path + name.
 */
const EXCEPTIONS: Record<string, string> = {
  'app/src/store/index.ts#User':
    'Client store user model (role: admin | member | guest, single name). Not the API user.',
  'app/src/store/index.ts#NotificationType':
    'UI toast kinds (info | success | warning | error). Unrelated to the in-app notification types.',
  'mobile/src/lib/api.ts#ApiResponse':
    'Client-side fetch result wrapper (ok / numeric status / error). Not the wire envelope.',
  'sdk/src/types.ts#PaginatedResult':
    'SDK alias for the shared PaginatedResponse, kept for existing SDK callers (see sdk/src/types.ts).',
};

const DECLARATION = /^export (?:interface|type) (\w+)\b/gm;

function sharedTypeNames(): Set<string> {
  const names = new Set<string>();
  for (const file of DOMAIN_MODULES) {
    const source = readFileSync(join(TYPES_SRC, file), 'utf8');
    for (const match of source.matchAll(DECLARATION)) names.add(match[1]!);
  }
  return names;
}

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry === 'node_modules' || entry === '__tests__' || entry === 'dist') continue;
      out.push(...sourceFiles(full));
    } else if (/\.tsx?$/.test(entry) && !/\.(test|spec)\.tsx?$/.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

function findLocalCopies(shared: Set<string>): string[] {
  const hits: string[] = [];
  for (const pkg of SCANNED_PACKAGES) {
    const srcDir = join(PACKAGES_DIR, pkg, 'src');
    try {
      statSync(srcDir);
    } catch {
      continue; // package not present in this checkout
    }
    for (const file of sourceFiles(srcDir)) {
      const rel = relative(PACKAGES_DIR, file).split('\\').join('/');
      const source = readFileSync(file, 'utf8');
      for (const match of source.matchAll(DECLARATION)) {
        const name = match[1]!;
        if (!shared.has(name)) continue;
        if (EXCEPTIONS[`${rel}#${name}`]) continue;
        hits.push(`${rel}#${name}`);
      }
    }
  }
  return hits;
}

describe('[#2092] shared DTOs are not re-declared in other packages', () => {
  it('finds the canonical domain types it guards', () => {
    const shared = sharedTypeNames();
    expect(shared.has('User')).toBe(true);
    expect(shared.has('ApiResponse')).toBe(true);
    expect(shared.has('Tip')).toBe(true);
  });

  it('has no unexplained local declarations of shared type names', () => {
    const copies = findLocalCopies(sharedTypeNames());
    expect(
      copies,
      `Local copies of shared types found. Import them from @bluecollar/types instead, ` +
        `or justify the name clash in EXCEPTIONS in this test:\n${copies.join('\n')}`,
    ).toEqual([]);
  });

  it('every exception still matches a real declaration (no stale allowlist entries)', () => {
    const shared = sharedTypeNames();
    for (const key of Object.keys(EXCEPTIONS)) {
      const [rel, name] = key.split('#') as [string, string];
      const source = readFileSync(join(PACKAGES_DIR, rel), 'utf8');
      const declared = [...source.matchAll(DECLARATION)].some((m) => m[1] === name);
      expect(declared, `Stale exception ${key}: declaration no longer exists`).toBe(true);
      expect(shared.has(name), `Stale exception ${key}: name is no longer a shared type`).toBe(
        true,
      );
    }
  });
});
