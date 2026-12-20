import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as React from 'react';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderWithIntl as render } from '@/__tests__/render-with-intl';
import SearchFilters from '@/components/SearchFilters';
import FilterPanel from '@/components/Filters/FilterPanel';
import MobileFilterSheet from '@/components/Filters/MobileFilterSheet';
import { EMPTY_FILTERS, type FilterValues } from '@/hooks/useFilterState';

const componentSource = (path: string) =>
  readFileSync(resolve(__dirname, '../components', path), 'utf8');

describe('consolidated search filters (#1998)', () => {
  it('defines the filter state once for search and discovery controls', () => {
    const sources = [
      componentSource('SearchFilters.tsx'),
      componentSource('Filters/FilterPanel.tsx'),
      componentSource('Filters/ActiveFilters.tsx'),
      componentSource('Filters/MobileFilterSheet.tsx'),
      componentSource('Search/SearchInput.tsx'),
      readFileSync(resolve(__dirname, '../hooks/useFilterState.ts'), 'utf8'),
    ];
    const declarations = sources.flatMap((source) => [
      ...source.matchAll(/(?:interface|type)\s+(?:SelectedFilters|FilterValues)\s*(?:=|\{)/g),
    ]);
    expect(declarations).toHaveLength(1);
    expect(sources[0]).toMatch(/(?:import|export).*SelectedFilters.*(?:from|\})/);
  });

  it('keeps the public SearchFilters selection and clear callbacks', async () => {
    const user = userEvent.setup();
    const onFilterChange = vi.fn();
    render(
      <SearchFilters
        categories={[{ id: 'plumbing', label: 'Plumbing' }]}
        onFilterChange={onFilterChange}
      />,
    );

    await user.click(screen.getByRole('checkbox', { name: 'Plumbing' }));
    expect(onFilterChange).toHaveBeenLastCalledWith({
      categories: ['plumbing'],
      ratings: [],
      locations: [],
    });
    await user.click(screen.getByRole('button', { name: /clear all/i }));
    expect(onFilterChange).toHaveBeenLastCalledWith({
      categories: [],
      ratings: [],
      locations: [],
    });
  });

  it('shows the same selected discovery filter in desktop and mobile controls', async () => {
    const user = userEvent.setup();
    const categories = [
      { id: 'plumbing', name: 'Plumbing', slug: 'plumbing' },
    ] as React.ComponentProps<typeof FilterPanel>['categories'];
    function ControlledFilters() {
      const [filters, setFilters] = React.useState<FilterValues>(EMPTY_FILTERS);
      return (
        <>
          <FilterPanel
            filters={filters}
            categories={categories}
            onChange={setFilters}
            onReset={() => setFilters(EMPTY_FILTERS)}
          />
          <MobileFilterSheet
            filters={filters}
            categories={categories}
            onChange={setFilters}
            onReset={() => setFilters(EMPTY_FILTERS)}
          />
        </>
      );
    }
    render(<ControlledFilters />);
    await user.click(screen.getByRole('radio', { name: 'Plumbing' }));
    await user.click(screen.getByRole('button', { name: /filters/i }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('radio', { name: 'Plumbing' })).toBeChecked();
  });
});
