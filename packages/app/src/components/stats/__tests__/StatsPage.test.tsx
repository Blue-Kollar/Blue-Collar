import { render, screen } from '@testing-library/react';
import { vi } from 'vitest';
import StatsPage from '@/app/[locale]/stats/page';
import { useProtocolMetrics } from '@/hooks/queries';

vi.mock('@/hooks/queries', () => ({
  useProtocolMetrics: vi.fn(),
}));

const mockedUseProtocolMetrics = useProtocolMetrics as unknown as ReturnType<typeof vi.fn>;

const baseMetrics = {
  dataFreshness: '2024-01-01T00:00:00.000Z',
  totalRegistrations: 120,
  activeWorkers: 45,
  totalTipVolume: 1234.567,
  totalTipCount: 89,
  totalEscrowVolume: 9876.543,
  activeEscrows: 12,
  totalDisputes: 10,
  resolvedDisputes: 8,
};

describe('StatsPage', () => {
  it('renders the loading skeleton while loading', () => {
    mockedUseProtocolMetrics.mockReturnValue({ data: undefined, isLoading: true });
    const { container } = render(<StatsPage />);
    expect(container.querySelectorAll('.h-32').length).toBe(8);
  });

  it('renders a failure message when metrics are missing', () => {
    mockedUseProtocolMetrics.mockReturnValue({ data: undefined, isLoading: false });
    render(<StatsPage />);
    expect(screen.getByText('Failed to load metrics')).toBeInTheDocument();
  });

  it('renders the dashboard with formatted metrics', () => {
    mockedUseProtocolMetrics.mockReturnValue({ data: baseMetrics, isLoading: false });
    render(<StatsPage />);

    expect(screen.getByText('Protocol Health Dashboard')).toBeInTheDocument();
    expect(screen.getByText('120')).toBeInTheDocument();
    expect(screen.getByText('45')).toBeInTheDocument();
    expect(screen.getByText('1234.57')).toBeInTheDocument();
    expect(screen.getByText('89 transactions')).toBeInTheDocument();
    expect(screen.getByText('9876.54')).toBeInTheDocument();
    expect(screen.getByText('12 active')).toBeInTheDocument();
    expect(screen.getByText('10')).toBeInTheDocument();
    expect(screen.getByText('8')).toBeInTheDocument();
    expect(screen.getByText('80.0% resolution rate')).toBeInTheDocument();
  });

  it('shows 0% resolution rate when there are no disputes', () => {
    mockedUseProtocolMetrics.mockReturnValue({
      data: { ...baseMetrics, totalDisputes: 0, resolvedDisputes: 0 },
      isLoading: false,
    });
    render(<StatsPage />);
    expect(screen.getByText('0% resolution rate')).toBeInTheDocument();
  });
});
