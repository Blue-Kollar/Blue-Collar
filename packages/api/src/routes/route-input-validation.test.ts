/**
 * Route input validation guard — issue #2025.
 *
 * Verifies:
 *  - the number of mutating routes (POST/PUT/PATCH/DELETE) that do not reference a
 *    validation middleware is a ratchet: it may only go down. New unvalidated
 *    mutations fail the test; fixing one requires lowering UNVALIDATED_MUTATION_CEILING.
 *  - the admin and user routes that accept bodies are wired to validate()
 *  - every validate(...) call in src/routes uses an identifier that is imported
 *    (no dangling or misspelled schema references)
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const routesDir = path.resolve(here);

/** Current number of unvalidated mutating routes. Ratchet: only lower this. */
const UNVALIDATED_MUTATION_CEILING = 85;

const routeFiles = readdirSync(routesDir)
  .filter((f) => f.endsWith('.ts') && !f.includes('.test.'))
  .sort();

const sources = new Map(routeFiles.map((f) => [f, readFileSync(path.join(routesDir, f), 'utf8')]));

const MUTATION = /^\s*router\.(post|put|patch|delete)\(/;

function unvalidatedMutations(): string[] {
  const found: string[] = [];
  for (const [file, src] of sources) {
    src.split('\n').forEach((line, i) => {
      if (MUTATION.test(line) && !/validate/i.test(line)) {
        found.push(`${file}:${i + 1}`);
      }
    });
  }
  return found;
}

describe('route input validation', () => {
  it('does not grow the number of unvalidated mutating routes', () => {
    const current = unvalidatedMutations();
    expect(current.length, `new unvalidated mutations:\n${current.join('\n')}`).toBeLessThanOrEqual(
      UNVALIDATED_MUTATION_CEILING,
    );
  });

  it('validates the admin bulk and worker import mutations', () => {
    const admin = sources.get('admin.ts')!;
    for (const route of [
      "'/workers/bulk-toggle'",
      "'/workers/bulk-delete'",
      "'/users/bulk-suspend'",
      "'/users/bulk-unsuspend'",
    ]) {
      const line = admin.split('\n').find((l) => l.includes(route));
      expect(line, route).toBeDefined();
      expect(line).toMatch(/validate\(/);
    }
  });

  it('validates the user profile and push-subscription mutations', () => {
    const users = sources.get('users.ts')!;
    for (const route of [
      "'/me', authenticate, validate(updateProfileRules)",
      "'/me/push-subscription', authenticate, validate(pushSubscriptionRules)",
    ]) {
      expect(users).toContain(route);
    }
  });

  it('every validate(...) call references an imported schema', () => {
    for (const [file, src] of sources) {
      const calls = [...src.matchAll(/validate\((\w+)/g)].map((m) => m[1]!);
      for (const name of new Set(calls)) {
        const imported =
          new RegExp(`import\\s*\\{[^}]*\\b${name}\\b[^}]*\\}\\s*from`, 's').test(src) ||
          new RegExp(`(const|let|function)\\s+${name}\\b`).test(src);
        expect(imported, `${file} uses validate(${name}) without importing it`).toBe(true);
      }
    }
  });
});
