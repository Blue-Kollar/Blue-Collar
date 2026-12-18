/**
 * Behavioural tests for the generic `Table` component.
 *
 * Tests only. Pins the public props contract (columns, sorting, selection,
 * row actions, pagination, empty and loading states) that must hold when the
 * component is decomposed into header, row, pagination, and sort/selection hooks.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import messages from '@/messages/en.json';
import { Table, type ColumnDef } from '@/components/Table/Table';

vi.mock('@/lib/utils', () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(' '),
}));

vi.mock('next-intl', () => ({
  useTranslations: (namespace: string) => (key: string, params?: Record<string, unknown>) => {
    const raw: string =
      (messages as Record<string, Record<string, string>>)[namespace]?.[key] ??
      `${namespace}.${key}`;
    if (!params) return raw;
    return Object.entries(params).reduce(
      (acc, [name, value]) => acc.split(`{${name}}`).join(String(value)),
      raw,
    );
  },
}));

interface Row {
  id: number;
  name: string;
  city: string;
}

const rows: Row[] = [
  { id: 1, name: 'Ada', city: 'Lagos' },
  { id: 2, name: 'Grace', city: 'Austin' },
  { id: 3, name: 'Linus', city: 'Helsinki' },
];

const columns: ColumnDef<Row>[] = [
  { key: 'name', header: 'Name', sortable: true },
  { key: 'city', header: 'City' },
];

function renderTable(overrides: Partial<React.ComponentProps<typeof Table<Row>>> = {}) {
  return render(<Table<Row> aria-label="Workers" columns={columns} data={rows} {...overrides} />);
}

describe('Table – rendering', () => {
  it('renders the table with its accessible label', () => {
    renderTable();
    expect(screen.getByRole('table', { name: 'Workers' })).toBeInTheDocument();
  });

  it('renders one header per column', () => {
    renderTable();
    expect(screen.getByRole('columnheader', { name: /name/i })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: /city/i })).toBeInTheDocument();
  });

  it('renders cell values from row[key] when no cell renderer is given', () => {
    renderTable();
    expect(screen.getAllByText('Ada').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Helsinki').length).toBeGreaterThan(0);
  });

  it('uses a custom cell renderer when provided', () => {
    renderTable({
      columns: [{ key: 'name', header: 'Name', cell: (r) => `Hi ${r.name}` }],
    });
    expect(screen.getAllByText('Hi Grace').length).toBeGreaterThan(0);
  });

  it('shows the empty message when there is no data', () => {
    renderTable({ data: [], emptyMessage: 'Nobody here' });
    expect(screen.getAllByText('Nobody here').length).toBeGreaterThan(0);
  });

  it('marks the table busy while loading', () => {
    renderTable({ loading: true });
    expect(screen.getByRole('table', { name: 'Workers' })).toHaveAttribute('aria-busy', 'true');
  });
});

describe('Table – sorting', () => {
  it('calls onSort ascending first when a sortable header is clicked', async () => {
    const user = userEvent.setup();
    const onSort = vi.fn();
    renderTable({ onSort });
    await user.click(screen.getByRole('columnheader', { name: /name/i }));
    expect(onSort).toHaveBeenCalledWith('name', 'asc');
  });

  it('toggles to descending when the active sort column is clicked again', async () => {
    const user = userEvent.setup();
    const onSort = vi.fn();
    renderTable({ onSort, sortKey: 'name', sortDir: 'asc' });
    await user.click(screen.getByRole('columnheader', { name: /name/i }));
    expect(onSort).toHaveBeenCalledWith('name', 'desc');
  });

  it('does not sort when the column is not sortable', async () => {
    const user = userEvent.setup();
    const onSort = vi.fn();
    renderTable({ onSort });
    await user.click(screen.getByRole('columnheader', { name: /city/i }));
    expect(onSort).not.toHaveBeenCalled();
  });

  it('exposes aria-sort on the active sortable column', () => {
    renderTable({ sortKey: 'name', sortDir: 'desc' });
    expect(screen.getByRole('columnheader', { name: /name/i })).toHaveAttribute(
      'aria-sort',
      'descending',
    );
  });
});

describe('Table – selection', () => {
  it('renders no checkboxes unless selectable', () => {
    renderTable();
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
  });

  it('selecting a row reports the new id set', async () => {
    const user = userEvent.setup();
    const onSelectionChange = vi.fn();
    renderTable({ selectable: true, selectedIds: new Set(), onSelectionChange });
    // checkboxes[0] is select-all; checkboxes[1] is the first row.
    const checkboxes = screen.getAllByRole('checkbox');
    await user.click(checkboxes[1]);
    const [next] = onSelectionChange.mock.calls[0];
    expect(next).toEqual(new Set([1]));
  });

  it('select-all adds every row id when none are selected', async () => {
    const user = userEvent.setup();
    const onSelectionChange = vi.fn();
    renderTable({ selectable: true, selectedIds: new Set(), onSelectionChange });
    await user.click(
      screen.getAllByRole('checkbox', { name: messages.componentText.selectAll })[0],
    );
    const [next] = onSelectionChange.mock.calls[0];
    expect([...next].sort()).toEqual([1, 2, 3]);
  });

  it('select-all clears the page when every row is already selected', async () => {
    const user = userEvent.setup();
    const onSelectionChange = vi.fn();
    renderTable({
      selectable: true,
      selectedIds: new Set([1, 2, 3]),
      onSelectionChange,
    });
    await user.click(
      screen.getAllByRole('checkbox', { name: messages.componentText.selectAll })[0],
    );
    const [next] = onSelectionChange.mock.calls[0];
    expect(next.size).toBe(0);
  });
});

describe('Table – row actions', () => {
  it('invokes the action with the row it belongs to', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    renderTable({ rowActions: [{ label: 'Remove', onClick, variant: 'danger' }] });
    const [button] = screen.getAllByRole('button', { name: 'Remove' });
    await user.click(button);
    expect(onClick).toHaveBeenCalledWith(rows[0]);
  });

  it('disables an action for rows where disabled(row) is true', () => {
    renderTable({
      rowActions: [{ label: 'Remove', onClick: vi.fn(), disabled: (r) => r.id === 2 }],
    });
    const buttons = screen.getAllByRole('button', { name: 'Remove' });
    expect(buttons.some((b) => (b as HTMLButtonElement).disabled)).toBe(true);
  });
});

describe('Table – pagination', () => {
  it('shows page position and total when total is given', () => {
    renderTable({ total: 45, pageSize: 20, page: 2 });
    expect(screen.getAllByText(/45/).length).toBeGreaterThan(0);
  });

  it('calls onPageChange with the next page', async () => {
    const user = userEvent.setup();
    const onPageChange = vi.fn();
    renderTable({ total: 45, pageSize: 20, page: 1, onPageChange });
    const [next] = screen.getAllByRole('button', { name: messages.componentText.next });
    await user.click(next);
    expect(onPageChange).toHaveBeenCalledWith(2);
  });

  it('calls onPageChange with the previous page', async () => {
    const user = userEvent.setup();
    const onPageChange = vi.fn();
    renderTable({ total: 45, pageSize: 20, page: 2, onPageChange });
    const [prev] = screen.getAllByRole('button', { name: messages.componentText.previous });
    await user.click(prev);
    expect(onPageChange).toHaveBeenCalledWith(1);
  });
});
