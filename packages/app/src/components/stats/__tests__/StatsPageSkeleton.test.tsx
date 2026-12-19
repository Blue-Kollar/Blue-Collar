import { render } from '@testing-library/react';
import { StatsPageSkeleton } from '@/components/stats/StatsPageSkeleton';

describe('StatsPageSkeleton', () => {
  it('renders eight placeholder cards', () => {
    const { container } = render(<StatsPageSkeleton />);
    expect(container.querySelectorAll('.h-32').length).toBe(8);
  });
});

export default function StatsPage() {
  const { data: metrics, isLoading: loading } = useProtocolMetrics();

  if (loading) {
    return <StatsPageSkeleton />;
  }

  if (!metrics) return <div className="container mx-auto p-6">Failed to load metrics</div>;

  return (
    <div className="container mx-auto p-6 space-y-6">
      <StatsHeader dataFreshness={metrics.dataFreshness} />
      <StatsGrid metrics={metrics} />
    </div>
  );
}
