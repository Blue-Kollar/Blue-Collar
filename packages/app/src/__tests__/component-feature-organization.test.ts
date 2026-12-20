import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve, dirname, extname } from 'node:path';
import { describe, expect, it } from 'vitest';

const components = resolve(__dirname, '../components');
const features = join(components, 'features');

function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const path = join(directory, entry);
    if (entry === '__tests__' || entry.endsWith('.stories.tsx')) return [];
    return statSync(path).isDirectory()
      ? sourceFiles(path)
      : /\.(ts|tsx)$/.test(entry)
        ? [path]
        : [];
  });
}

describe('feature component organization (#1999)', () => {
  it('places feature components under components/features', () => {
    const featureDirectories = readdirSync(features).filter((entry) =>
      statSync(join(features, entry)).isDirectory(),
    );
    expect(featureDirectories.length).toBeGreaterThan(0);

    // Root-level component implementations obscure ownership. Compatibility
    // exports may remain, but they should have no JSX or component body.
    const rootComponents = readdirSync(components)
      .filter((entry) => entry.endsWith('.tsx'))
      .filter((entry) =>
        /\b(return\s*\(|=>\s*<)/.test(readFileSync(join(components, entry), 'utf8')),
      );
    expect(rootComponents).toEqual([]);
  });

  it('keeps relative feature imports free of barrel cycles', () => {
    const files = sourceFiles(features);
    const fileSet = new Set(files);
    const edges = new Map<string, string[]>();
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      const imports = [...source.matchAll(/(?:from\s*|import\s*\()\s*['"](\.[^'"]+)['"]/g)];
      const dependencies = imports.flatMap((match) => {
        const target = resolve(dirname(file), match[1]);
        const candidates = extname(target)
          ? [target]
          : [target + '.ts', target + '.tsx', join(target, 'index.ts'), join(target, 'index.tsx')];
        return candidates.filter((candidate) => fileSet.has(candidate));
      });
      edges.set(file, dependencies);
    }

    const visiting = new Set<string>();
    const visited = new Set<string>();
    const visit = (file: string, trail: string[]) => {
      if (visiting.has(file))
        throw new Error(`Feature import cycle: ${[...trail, file].join(' -> ')}`);
      if (visited.has(file)) return;
      visiting.add(file);
      for (const dependency of edges.get(file) ?? []) visit(dependency, [...trail, file]);
      visiting.delete(file);
      visited.add(file);
    };
    for (const file of files) visit(file, []);
    expect(visited.size).toBe(files.length);
  });
});
