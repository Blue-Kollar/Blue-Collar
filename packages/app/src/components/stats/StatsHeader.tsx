('use client');

import { formatDate } from '@/lib/utils';

interface StatsHeaderProps {
  dataFreshness: string | number | Date;
}

export function StatsHeader({ dataFreshness }: StatsHeaderProps) {
  return (
    <div className="flex justify-between items-center">
      <h1 className="text-3xl font-bold">Protocol Health Dashboard</h1>
      <span className="text-sm text-muted-foreground">
        Last updated:{' '}
        {formatDate(dataFreshness, {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        })}
      </span>
    </div>
  );
}
