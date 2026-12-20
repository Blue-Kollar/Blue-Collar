import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import WorkersDiscovery from '@/components/WorkersDiscovery';

const replace = vi.fn();
const router = { replace };
let params = new URLSearchParams();
const getWorkers = vi.fn();
const getCategories = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => router,
  useSearchParams: () => params,
}));
vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));
vi.mock('@/hooks/useDebounce', () => ({ useDebounce: (value: string) => value }));
vi.mock('@/lib/api', () => ({
  getWorkers: (...args: unknown[]) => getWorkers(...args),
  getCategories: (...args: unknown[]) => getCategories(...args),
}));
vi.mock('@/components/WorkerCard', () => ({
  default: ({ worker }: { worker: { id: string } }) => <div>{worker.id}</div>,
}));
vi.mock('@/components/Skeleton', () => ({ WorkerCardSkeleton: () => <div>loading</div> }));
vi.mock('@/components/ErrorState', () => ({ default: () => <div>error</div> }));
vi.mock('@/components/Pagination', () => ({ default: () => null }));
vi.mock('@/components/Search/SearchInput', () => ({
  default: ({ value, onChange }: { value: string; onChange: (value: string) => void }) => (
    <input
      aria-label="Search workers"
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  ),
}));
vi.mock('@/components/Filters/FilterPanel', async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>();
  return {
    ...original,
    default: ({
      onChange,
    }: {
      onChange: (filters: { category: string; city: string; state: string }) => void;
    }) => (
      <button onClick={() => onChange({ category: 'electrical', city: '', state: '' })}>
        Electrical
      </button>
    ),
  };
});
vi.mock('@/components/Filters/MobileFilterSheet', () => ({ default: () => null }));
vi.mock('@/components/Filters/ActiveFilters', () => ({ default: () => null }));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}

const result = (id: string) => ({
  data: [{ id }],
  meta: { page: 1, pages: 1, total: 1, limit: 20 },
});

beforeEach(() => {
  params = new URLSearchParams();
  replace.mockReset();
  getWorkers.mockReset();
  getCategories.mockReset().mockResolvedValue({ data: [] });
});

describe('discovery data hook contract (#1997)', () => {
  it('owns discovery API calls in hooks instead of the view component', () => {
    const source = readFileSync(resolve(__dirname, '../components/WorkersDiscovery.tsx'), 'utf8');
    const hookDirectory = resolve(__dirname, '../hooks');
    const hooks = readdirSync(hookDirectory).filter((name) =>
      /^use.*Discovery.*\.tsx?$/.test(name),
    );
    expect(hooks.length).toBeGreaterThan(0);
    expect(source).not.toMatch(/\b(?:getWorkers|getCategories)\s*\(/);
  });

  it('hydrates the query from the URL and writes changed filters back to it', async () => {
    params = new URLSearchParams('search=welder&category=plumbing&page=2');
    getWorkers.mockResolvedValue(result('initial'));
    render(<WorkersDiscovery />);

    expect(screen.getByRole('textbox', { name: 'Search workers' })).toHaveValue('welder');
    await waitFor(() =>
      expect(getWorkers).toHaveBeenCalledWith(
        expect.objectContaining({
          search: 'welder',
          category: 'plumbing',
          page: '2',
          limit: '20',
        }),
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Electrical' }));
    await waitFor(() =>
      expect(replace).toHaveBeenLastCalledWith(expect.stringContaining('category=electrical'), {
        scroll: false,
      }),
    );
    expect(getWorkers).toHaveBeenLastCalledWith(
      expect.objectContaining({
        category: 'electrical',
        page: '1',
      }),
    );
  });

  it('ignores a stale response after filters change', async () => {
    const oldRequest = deferred<ReturnType<typeof result>>();
    const newRequest = deferred<ReturnType<typeof result>>();
    getWorkers.mockReturnValueOnce(oldRequest.promise).mockReturnValueOnce(newRequest.promise);
    render(<WorkersDiscovery />);
    await waitFor(() => expect(getWorkers).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('button', { name: 'Electrical' }));
    await waitFor(() => expect(getWorkers).toHaveBeenCalledTimes(2));
    newRequest.resolve(result('new-worker'));
    expect(await screen.findByText('new-worker')).toBeInTheDocument();
    oldRequest.resolve(result('old-worker'));
    await waitFor(() => expect(screen.queryByText('old-worker')).not.toBeInTheDocument());
    expect(screen.getByText('new-worker')).toBeInTheDocument();
  });
});
