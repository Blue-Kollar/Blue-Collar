('use client');

import { StatCard } from '@/components/stats/StatCard';

interface StatsGridMetrics {
  totalRegistrations: number;
  activeWorkers: number;
  totalTipVolume: number;
  totalTipCount: number;
  totalEscrowVolume: number;
  activeEscrows: number;
  totalDisputes: number;
  resolvedDisputes: number;
}

interface StatsGridProps {
  metrics: StatsGridMetrics;
}

export function StatsGrid({ metrics }: StatsGridProps) {
  const disputeRate =
    metrics.totalDisputes > 0
      ? ((metrics.resolvedDisputes / metrics.totalDisputes) * 100).toFixed(1)
      : '0';

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
      <StatCard title="Total Registrations" value={metrics.totalRegistrations} />
      <StatCard title="Active Workers" value={metrics.activeWorkers} />
      <StatCard
        title="Total Tips (XLM)"
        value={metrics.totalTipVolume.toFixed(2)}
        subtitle={`${metrics.totalTipCount} transactions`}
      />
      <StatCard
        title="Escrow Volume (XLM)"
        value={metrics.totalEscrowVolume.toFixed(2)}
        subtitle={`${metrics.activeEscrows} active`}
      />
      <StatCard title="Total Disputes" value={metrics.totalDisputes} />
      <StatCard
        title="Resolved Disputes"
        value={metrics.resolvedDisputes}
        subtitle={`${disputeRate}% resolution rate`}
      />
    </div>
  );
}
