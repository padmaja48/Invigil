'use client';

import { useQuery } from '@tanstack/react-query';
import { Activity, Users, Shield, AlertTriangle, ArrowUpRight } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';
import { DashboardShell } from '@/components/layout/dashboard-shell';
import { PageHeader } from '@/components/layout/page-header';
import { StatCard } from '@/components/dashboard/stat-card';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/dashboard/data-table';
import Link from 'next/link';

function ScoreChart({ buckets }: { buckets: { range: string; count: number }[] }) {
  const max = Math.max(1, ...buckets.map((b) => b.count));
  return (
    <div className="flex items-end gap-1.5 h-32 pt-4">
      {buckets.map((b) => (
        <div key={b.range} className="flex-1 flex flex-col items-center gap-1">
          <div
            className="w-full rounded-sm bg-primary/15 hover:bg-primary/25 transition-colors"
            style={{ height: `${(b.count / max) * 100}%`, minHeight: b.count ? 4 : 2 }}
          />
        </div>
      ))}
    </div>
  );
}

export default function DashboardPage() {
  const { token, user } = useAuth();
  const { data: overview } = useQuery({
    queryKey: ['analytics-overview'],
    queryFn: () => api.analyticsOverview(token!),
    enabled: !!token,
  });
  const { data: sessions = [] } = useQuery({
    queryKey: ['sessions'],
    queryFn: () => api.sessions(token!),
    enabled: !!token,
  });

  const liveSessions = (sessions as { status: string }[]).filter((s) => s.status === 'LIVE').length;
  const activity = (overview?.recentSubmissions ?? []).map((s, i) => ({
    id: String(i),
    event: `${s.candidate} submitted — ${s.assessment}${s.score != null ? ` (${s.score}/${s.maxScore})` : ''}`,
    time: s.submittedAt ? new Date(s.submittedAt).toLocaleString() : '—',
    type: s.status === 'PUBLISHED' ? 'success' : 'info',
  }));

  return (
    <DashboardShell>
      <PageHeader
        title={`Good ${new Date().getHours() < 12 ? 'morning' : 'afternoon'}, ${user?.name?.split(' ')[0] || 'there'}`}
        description="Here's what's happening across your assessment operations today."
        actions={
          <div className="flex gap-2">
            <Link href="/dashboard/invigilator">
              <Button variant="outline" size="sm" className="h-8 text-xs">Live monitor</Button>
            </Link>
            <Link href="/dashboard/assessments">
              <Button size="sm" className="h-8 text-xs">New assessment</Button>
            </Link>
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4 mb-6">
        <StatCard title="Assessments" value={overview?.assessments ?? 0} trend="neutral" />
        <StatCard title="Sessions" value={overview?.sessions ?? 0} change={liveSessions ? `${liveSessions} live` : undefined} trend="neutral" />
        <StatCard title="Candidates" value={overview?.candidates ?? 0} trend="neutral" />
        <StatCard title="Integrity alerts" value={overview?.integrityAlerts ?? 0} trend="down" />
      </div>

      <div className="grid gap-4 lg:grid-cols-3 mb-6">
        <Card className="lg:col-span-2">
          <CardHeader className="flex-row items-center justify-between pb-0">
            <div>
              <CardTitle>Score distribution</CardTitle>
              <p className="text-[12px] text-muted-foreground mt-0.5">Across all submitted attempts</p>
            </div>
            <Badge variant="secondary" className="text-[10px] font-medium">{overview?.avgScore ?? 0}% avg</Badge>
          </CardHeader>
          <CardContent>
            {overview ? <ScoreChart buckets={overview.scoreDistribution} /> : <div className="h-32 animate-pulse bg-muted rounded" />}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Quick actions</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {[
              { label: 'Schedule new session', href: '/dashboard/assessments', icon: Activity },
              { label: 'Import candidates', href: '/dashboard/candidates', icon: Users },
              { label: 'Open live monitor', href: '/dashboard/invigilator', icon: Shield },
              { label: 'View integrity reports', href: '/dashboard/reports', icon: AlertTriangle },
            ].map((action) => (
              <Link
                key={action.label}
                href={action.href}
                className="flex items-center justify-between px-3 py-2.5 rounded-lg border border-border/60 hover:bg-background-secondary transition-colors group"
              >
                <div className="flex items-center gap-2.5">
                  <action.icon className="h-3.5 w-3.5 text-muted-foreground" />
                  <span className="text-[13px] font-medium">{action.label}</span>
                </div>
                <ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity" />
              </Link>
            ))}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-3 mb-6">
        <Card>
          <CardHeader className="pb-0"><CardTitle>Performance</CardTitle></CardHeader>
          <CardContent className="space-y-4 pt-4">
            {[
              { label: 'Average score', value: `${overview?.avgScore ?? 0}%` },
              { label: 'Pass rate', value: `${overview?.passRate ?? 0}%` },
              { label: 'Completion rate', value: `${overview?.completionRate ?? 0}%` },
            ].map((m) => (
              <div key={m.label} className="flex items-center justify-between">
                <span className="text-[13px] text-muted-foreground">{m.label}</span>
                <span className="text-[15px] font-semibold tabular-nums">{m.value}</span>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader className="flex-row items-center justify-between pb-0">
            <CardTitle>Recent submissions</CardTitle>
            <Link href="/dashboard/reports">
              <Button variant="ghost" size="sm" className="h-7 text-xs text-muted-foreground">View all</Button>
            </Link>
          </CardHeader>
          <CardContent className="space-y-3 pt-4">
            {(overview?.recentSubmissions ?? []).slice(0, 5).map((s) => (
              <div key={s.id} className="flex items-center gap-4">
                <div className="flex-1 min-w-0">
                  <p className="text-[13px] font-medium truncate">{s.candidate}</p>
                  <p className="text-[11px] text-muted-foreground truncate">{s.assessment}</p>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="text-[13px] font-semibold tabular-nums">
                    {s.score != null && s.maxScore != null ? `${s.score}/${s.maxScore}` : 'Pending'}
                  </span>
                  <Badge variant={s.status === 'PUBLISHED' ? 'success' : 'warning'} className="text-[10px]">
                    {s.status}
                  </Badge>
                </div>
              </div>
            ))}
            {!overview?.recentSubmissions?.length && (
              <p className="text-sm text-muted-foreground py-4 text-center">No submissions yet</p>
            )}
          </CardContent>
        </Card>
      </div>

      <DataTable
        columns={[
          { key: 'event', header: 'Event', cell: (r) => <span className="text-[13px] font-medium">{r.event}</span> },
          { key: 'time', header: 'Time', cell: (r) => <span className="text-[13px] text-muted-foreground">{r.time}</span> },
          {
            key: 'type',
            header: 'Type',
            cell: (r) => (
              <Badge variant={r.type === 'warning' ? 'warning' : r.type === 'success' ? 'success' : 'secondary'} className="text-[10px]">
                {r.type}
              </Badge>
            ),
          },
        ]}
        data={activity}
        emptyMessage="No recent activity"
        toolbar={<span className="text-[13px] font-semibold">Recent activity</span>}
      />
    </DashboardShell>
  );
}
