/**
 * Accessibility and keyboard behaviour for the shared Table component (issue #1984).
 *
 * Covers: aria-sort on sortable headers, header scopes, keyboard sorting via
 * Enter/Space on sortable headers, and keyboard row selection.
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import { Table, type ColumnDef } from '@/components/Table';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string, params?: Record<string, unknown>) =>
    params ? `${key} ${Object.values(params).join(' ')}` : key,
}));

interface Row {
  id: number;
  name: string;
  city: string;
}

const columns: ColumnDef<Row>[] = [
  { key: 'name', header: 'Name', sortable: true },
  { key: 'city', header: 'City', sortable: false },
];

const data: Row[] = [
  { id: 1, name: 'Ada', city: 'Lagos' },
  { id: 2, name: 'Bola', city: 'Abuja' },
];

function getHeader(name: string) {
  return screen.getAllByRole('columnheader', { name: new RegExp(name) })[0];
}

describe('Table — header semantics (#1984)', () => {
  it('marks every column header with scope="col"', () => {
    render(<Table columns={columns} data={data} aria-label="People" />);
    const headers = screen.getAllByRole('columnheader');
    expect(headers).toHaveLength(2);
    headers.forEach((th) => expect(th).toHaveAttribute('scope', 'col'));
  });

  it('exposes aria-sort="ascending" on the active sorted column', () => {
    render(
      <Table
        columns={columns}
        data={data}
        sortKey="name"
        sortDir="asc"
        onSort={vi.fn()}
        aria-label="People"
      />,
    );
    expect(getHeader('Name')).toHaveAttribute('aria-sort', 'ascending');
  });

  it('exposes aria-sort="descending" when the active column is sorted descending', () => {
    render(
      <Table
        columns={columns}
        data={data}
        sortKey="name"
        sortDir="desc"
        onSort={vi.fn()}
        aria-label="People"
      />,
    );
    expect(getHeader('Name')).toHaveAttribute('aria-sort', 'descending');
  });

  it('omits aria-sort on sortable columns that are not the active sort', () => {
    render(
      <Table
        columns={columns}
        data={data}
        sortKey="name"
        sortDir="asc"
        onSort={vi.fn()}
        aria-label="People"
      />,
    );
    expect(getHeader('City')).not.toHaveAttribute('aria-sort');
  });

  it('exposes the table label through aria-label', () => {
    render(<Table columns={columns} data={data} aria-label="People" />);
    expect(screen.getByRole('table', { name: 'People' })).toBeInTheDocument();
  });
});

describe('Table — keyboard sorting (#1984)', () => {
  it('makes sortable headers reachable with the Tab key', () => {
    render(<Table columns={columns} data={data} onSort={vi.fn()} aria-label="People" />);
    const header = getHeader('Name');
    expect(header).toHaveAttribute('tabindex', '0');
  });

  it('does not make non-sortable headers focusable', () => {
    render(<Table columns={columns} data={data} onSort={vi.fn()} aria-label="People" />);
    expect(getHeader('City')).not.toHaveAttribute('tabindex');
  });

  it('sorts ascending when Enter is pressed on an unsorted sortable header', async () => {
    const user = userEvent.setup();
    const onSort = vi.fn();
    render(<Table columns={columns} data={data} onSort={onSort} aria-label="People" />);
    getHeader('Name').focus();
    await user.keyboard('{Enter}');
    expect(onSort).toHaveBeenCalledWith('name', 'asc');
  });

  it('toggles direction when Space is pressed on the active sorted header', async () => {
    const user = userEvent.setup();
    const onSort = vi.fn();
    render(
      <Table
        columns={columns}
        data={data}
        sortKey="name"
        sortDir="asc"
        onSort={onSort}
        aria-label="People"
      />,
    );
    getHeader('Name').focus();
    await user.keyboard(' ');
    expect(onSort).toHaveBeenCalledWith('name', 'desc');
  });

  it('does not sort when a non-sortable header receives Enter', async () => {
    const user = userEvent.setup();
    const onSort = vi.fn();
    render(<Table columns={columns} data={data} onSort={onSort} aria-label="People" />);
    getHeader('City').focus();
    await user.keyboard('{Enter}');
    expect(onSort).not.toHaveBeenCalled();
  });
});

describe('Table — keyboard selection (#1984)', () => {
  it('toggles a row checkbox with the keyboard', async () => {
    const user = userEvent.setup();
    const onSelectionChange = vi.fn();
    render(
      <Table
        columns={columns}
        data={data}
        selectable
        selectedIds={new Set()}
        onSelectionChange={onSelectionChange}
        aria-label="People"
      />,
    );
    const rowCheckbox = screen.getAllByRole('checkbox', { name: /selectRow/ })[0];
    rowCheckbox.focus();
    await user.keyboard(' ');
    expect(onSelectionChange).toHaveBeenCalledWith(new Set([1]));
  });

  it('selects all rows from the header checkbox using the keyboard', async () => {
    const user = userEvent.setup();
    const onSelectionChange = vi.fn();
    render(
      <Table
        columns={columns}
        data={data}
        selectable
        selectedIds={new Set()}
        onSelectionChange={onSelectionChange}
        aria-label="People"
      />,
    );
    const headerCell = screen.getAllByRole('columnheader')[0];
    const selectAll = within(headerCell).getByRole('checkbox', { name: 'selectAll' });
    selectAll.focus();
    await user.keyboard(' ');
    expect(onSelectionChange).toHaveBeenCalledWith(new Set([1, 2]));
  });
});
