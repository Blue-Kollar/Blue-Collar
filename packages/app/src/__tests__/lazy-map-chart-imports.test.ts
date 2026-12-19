import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const src = resolve(__dirname, '..');

function appSources(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    if (name === '__tests__' || name === 'e2e' || name.endsWith('.stories.tsx')) return [];
    return statSync(path).isDirectory() ? appSources(path) : /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

describe('lazy map and chart bundles (#1996)', () => {
  it('keeps the map and chart implementations out of static app imports', () => {
    const heavyModules = [
      '@/components/WorkerMap',
      '@/components/Dashboard/WorkerAnalyticsCharts',
      '@/components/charts/AdminCharts',
      '@/components/charts/CuratorCharts',
    ];
    const violations = appSources(src).flatMap((file) => {
      const source = readFileSync(file, 'utf8');
      return heavyModules
        .filter((module) => source.includes(module))
        .filter((module) =>
          new RegExp(`(?:import|export)\\s+(?!\\()[^;]*?from\\s*['"]${module}['"]`).test(source),
        )
        .map((module) => `${file}: ${module}`);
    });
    expect(violations).toEqual([]);
  });

  it('loads the map and worker analytics charts through dynamic client wrappers', () => {
    const wrappers = [
      ['components/LazyWorkerMap.tsx', 'WorkerMap'],
      ['components/Dashboard/LazyWorkerAnalyticsCharts.tsx', 'WorkerAnalyticsCharts'],
    ] as const;
    for (const [file, target] of wrappers) {
      const source = readFileSync(join(src, file), 'utf8');
      expect(source).toMatch(
        new RegExp(`dynamic\\s*\\(\\s*\\(\\)\\s*=>\\s*import\\(['"][^'"]*${target}['"]\\)`),
      );
      expect(source).toMatch(/ssr:\s*false/);
      expect(source).toMatch(/loading:\s*\(\)\s*=>/);
    }
  });
});
