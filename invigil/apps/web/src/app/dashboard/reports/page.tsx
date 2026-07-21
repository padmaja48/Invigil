'use client';

import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { api, ReportRow } from '@/lib/api';
import { DashboardShell } from '@/components/layout/dashboard-shell';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { DataTable } from '@/components/dashboard/data-table';

function downloadCsv(rows: ReportRow[]) {
  const header = ['Candidate', 'Email', 'Assessment', 'Session', 'Score', 'Max', 'Integrity', 'Status', 'Submitted'];
  const lines = rows.map((r) =>
    [r.candidate, r.email, r.assessment, r.session, r.score ?? '', r.maxScore ?? '', r.integrity, r.status, r.submittedAt ?? ''].join(','),
  );
  const blob = new Blob([[header.join(','), ...lines].join('\n')], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'invigil-report.csv';
  a.click();
  URL.revokeObjectURL(url);
}

export default function ReportsPage() {
  const { token } = useAuth();
  const { data: rows = [], isLoading } = useQuery({
    queryKey: ['reports'],
    queryFn: () => api.exportReport(token!),
    enabled: !!token,
  });

  const data = rows as ReportRow[];

  return (
    <DashboardShell>
      <PageHeader
        title="Reports"
        description="Candidate results, integrity summaries, and CSV export"
        breadcrumbs={[{ label: 'Reports' }]}
        actions={
          <Button size="sm" onClick={() => downloadCsv(data)} disabled={!data.length}>
            <Download className="h-4 w-4 mr-1.5" /> Export CSV
          </Button>
        }
      />

      <DataTable
        loading={isLoading}
        data={data.map((r, i) => ({ ...r, id: String(i) }))}
        columns={[
          { key: 'candidate', header: 'Candidate', cell: (r) => <span className="font-medium">{r.candidate}</span> },
          { key: 'assessment', header: 'Assessment', cell: (r) => r.assessment },
          { key: 'score', header: 'Score', cell: (r) => (r.score != null && r.maxScore != null ? `${r.score} / ${r.maxScore}` : '—') },
          { key: 'integrity', header: 'Integrity', cell: (r) => `${Math.round(r.integrity)}%` },
          { key: 'status', header: 'Status', cell: (r) => <Badge variant={r.status === 'PUBLISHED' ? 'success' : 'warning'}>{r.status}</Badge> },
          {
            key: 'submitted',
            header: 'Submitted',
            cell: (r) => <span className="text-muted-foreground text-xs">{r.submittedAt ? new Date(r.submittedAt).toLocaleString() : '—'}</span>,
          },
        ]}
        toolbar={<span className="text-sm font-semibold">{data.length} results</span>}
      />
    </DashboardShell>
  );
}
