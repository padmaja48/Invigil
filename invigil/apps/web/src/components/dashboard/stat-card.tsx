'use client';

import { cn } from '@/lib/utils';
import { LucideIcon, TrendingUp, TrendingDown, Minus } from 'lucide-react';

type StatCardProps = {
  title: string;
  value: string | number;
  change?: string;
  trend?: 'up' | 'down' | 'neutral';
  icon?: LucideIcon;
  className?: string;
};

export function StatCard({ title, value, change, trend = 'neutral', className }: StatCardProps) {
  const TrendIcon = trend === 'up' ? TrendingUp : trend === 'down' ? TrendingDown : Minus;

  return (
    <div className={cn('surface p-5', className)}>
      <p className="text-[13px] font-medium text-muted-foreground mb-3">{title}</p>
      <p className="text-[28px] font-semibold tracking-tight leading-none tabular-nums">{value}</p>
      {change && (
        <div className="flex items-center gap-1.5 mt-3">
          <span
            className={cn(
              'inline-flex items-center gap-1 text-[11px] font-medium px-1.5 py-0.5 rounded-md',
              trend === 'up' && 'text-success bg-success/10',
              trend === 'down' && 'text-destructive bg-destructive/10',
              trend === 'neutral' && 'text-muted-foreground bg-muted',
            )}
          >
            <TrendIcon className="h-3 w-3" />
            {change}
          </span>
        </div>
      )}
    </div>
  );
}
