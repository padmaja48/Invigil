'use client';

import {
  Library,
  Users,
  Code2,
  Database,
  FileBarChart,
  BarChart3,
  Award,
  Bell,
  Building2,
  Settings,
  type LucideIcon,
} from 'lucide-react';
import { DashboardShell } from '@/components/layout/dashboard-shell';
import { PageHeader } from '@/components/layout/page-header';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/dashboard/empty-state';

const ICONS = {
  Library,
  Users,
  Code2,
  Database,
  FileBarChart,
  BarChart3,
  Award,
  Bell,
  Building2,
  Settings,
} as const satisfies Record<string, LucideIcon>;

export type StubIconName = keyof typeof ICONS;

export function StubPage({
  title,
  description,
  icon,
  actionLabel = 'Coming soon',
}: {
  title: string;
  description: string;
  icon: StubIconName;
  actionLabel?: string;
}) {
  const Icon = ICONS[icon];
  return (
    <DashboardShell>
      <PageHeader title={title} description={description} breadcrumbs={[{ label: title }]} />
      <Card>
        <EmptyState icon={Icon} title={`${title} module`} description={description} action={{ label: actionLabel }} />
      </Card>
    </DashboardShell>
  );
}
