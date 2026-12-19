import { render, screen } from '@testing-library/react';
import { StatsHeader } from '@/components/stats/StatsHeader';

describe('StatsHeader', () => {
  it('renders the dashboard title and last updated timestamp', () => {
    render(<StatsHeader dataFreshness="2024-01-01T00:00:00.000Z" />);
    expect(screen.getByText('Protocol Health Dashboard')).toBeInTheDocument();
    expect(screen.getByText(/Last updated:/)).toBeInTheDocument();
  });
});
