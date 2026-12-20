import { render, screen } from '@testing-library/react';
import { StatCard } from '@/components/stats/StatCard';

describe('StatCard', () => {
  it('renders title and value without subtitle', () => {
    render(<StatCard title="Active Workers" value={42} />);
    expect(screen.getByText('Active Workers')).toBeInTheDocument();
    expect(screen.getByText('42')).toBeInTheDocument();
  });

  it('renders subtitle when provided', () => {
    render(<StatCard title="Total Tips (XLM)" value="10.00" subtitle="3 transactions" />);
    expect(screen.getByText('3 transactions')).toBeInTheDocument();
  });
});
