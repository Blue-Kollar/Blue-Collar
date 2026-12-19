/**
 * Policy checks for the generated SDK bindings (issue #2093).
 *
 * These keep the regeneration workflow reproducible in practice:
 *   - there is exactly one documented regeneration command, and it exists;
 *   - the generated directory is excluded from lint;
 *   - the README documents the command.
 */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';

const PKG_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const read = (rel: string) => readFileSync(join(PKG_ROOT, rel), 'utf8');

describe('[#2093] generated SDK bindings policy', () => {
  it('exposes one regeneration command that points at an existing script', () => {
    const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
    const command = pkg.scripts['generate:bindings'];
    expect(command, 'package.json must define scripts["generate:bindings"]').toBeTruthy();

    const match = /scripts\/[\w.-]+\.sh/.exec(command ?? '');
    expect(match, 'generate:bindings must invoke scripts/<name>.sh').not.toBeNull();
    expect(existsSync(join(PKG_ROOT, match![0]))).toBe(true);
  });

  it('excludes src/generated from ESLint', () => {
    expect(read('eslint.config.js')).toContain("'src/generated/**'");
  });

  it('documents the regeneration command in the README', () => {
    const readme = read('README.md');
    expect(readme).toContain('pnpm --filter @bluecollar/sdk generate:bindings');
  });

  it('keeps the generated header pointing at the same command', () => {
    expect(read('src/generated/index.ts')).toContain(
      'pnpm --filter @bluecollar/sdk generate:bindings',
    );
  });
});
