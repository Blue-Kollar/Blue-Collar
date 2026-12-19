import { render, screen } from '@testing-library/react';
import { StatsGrid } from '@/components/stats/StatsGrid';

const metrics = {
  totalRegistrations: 1,
  activeWorkers: 2,
  totalTipVolume: 3.456,
  totalTipCount: 4,
  totalEscrowVolume: 5.678,
  activeEscrows: 6,
  totalDisputes: 7,
  resolvedDisputes: 7,
};

describe('StatsGrid', () => {
  it('renders all stat cards with formatted values', () => {
    render(<StatsGrid metrics={metrics} />);
    expect(screen.getByText('Total Registrations')).toBeInTheDocument();
    expect(screen.getByText('3.46')).toBeInTheDocument();
    expect(screen.getByText('5.68')).toBeInTheDocument();
    expect(screen.getByText('100.0% resolution rate')).toBeInTheDocument();
  });
});
