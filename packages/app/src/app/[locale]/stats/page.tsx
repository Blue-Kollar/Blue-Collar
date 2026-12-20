'use client';

import { useProtocolMetrics } from '@/hooks/queries';
import { StatsPageSkeleton } from '@/components/stats/StatsPageSkeleton';
import { StatsHeader } from '@/components/stats/StatsHeader';
import { StatsGrid } from '@/components/stats/StatsGrid';

export default function StatsPage() {
  const { data: metrics, isLoading } = useProtocolMetrics();

  if (isLoading) {
    return <StatsPageSkeleton />;
  }

  if (!metrics) {
    return (
      <p role="alert" className="p-6 text-muted-foreground">
        Failed to load metrics
      </p>
    );
  }

  return (
    <div className="space-y-6 p-6">
      <StatsHeader dataFreshness={metrics.dataFreshness} />
      <StatsGrid metrics={metrics} />
    </div>
  );
}
