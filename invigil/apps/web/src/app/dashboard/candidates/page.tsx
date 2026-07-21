'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Upload, UserCheck, UserX } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { api, CandidateUser, BatchRow, DepartmentRow } from '@/lib/api';
import { DashboardShell } from '@/components/layout/dashboard-shell';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { DataTable } from '@/components/dashboard/data-table';

function parseCsv(text: string) {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const [name, email] = line.includes(',') ? line.split(',').map((s) => s.trim()) : ['', line.trim()];
      return { name: name || email.split('@')[0], email };
    });
}

export default function CandidatesPage() {
  const { token } = useAuth();
  const qc = useQueryClient();
  const [importText, setImportText] = useState('');
  const [importResult, setImportResult] = useState<string | null>(null);
  const [batchName, setBatchName] = useState('');
  const [batchCode, setBatchCode] = useState('');

  const { data: candidates = [], isLoading } = useQuery({
    queryKey: ['candidates'],
    queryFn: () => api.users(token!, 'CANDIDATE'),
    enabled: !!token,
  });

  const { data: sessions = [] } = useQuery({
    queryKey: ['sessions'],
    queryFn: () => api.sessions(token!),
    enabled: !!token,
  });

  const { data: batches = [] } = useQuery({
    queryKey: ['batches'],
    queryFn: () => api.batches(token!),
    enabled: !!token,
  });

  const { data: departments = [] } = useQuery({
    queryKey: ['departments'],
    queryFn: () => api.departments(token!),
    enabled: !!token,
  });

  const importMut = useMutation({
    mutationFn: () => api.bulkImport(token!, parseCsv(importText)),
    onSuccess: (res) => {
      setImportResult(`Created ${res.created}, skipped ${res.skipped}${res.errors.length ? `, ${res.errors.length} errors` : ''}`);
      qc.invalidateQueries({ queryKey: ['candidates'] });
      setImportText('');
    },
  });

  const toggleMut = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) => api.setUserActive(token!, id, isActive),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['candidates'] }),
  });

  const enrollMut = useMutation({
    mutationFn: (sessionId: string) => api.enrollSession(token!, sessionId, parseCsv(importText)),
    onSuccess: (res) => setImportResult(`Enrolled ${res.enrolled}, created ${res.created} new users`),
  });

  const batchMut = useMutation({
    mutationFn: () => api.createBatch(token!, { name: batchName, code: batchCode || undefined }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['batches'] }); setBatchName(''); setBatchCode(''); },
  });

  const assignMut = useMutation({
    mutationFn: ({ id, departmentId, batchId }: { id: string; departmentId?: string | null; batchId?: string | null }) =>
      api.assignUser(token!, id, { departmentId, batchId }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['candidates'] }),
  });

  const rows = candidates as CandidateUser[];
  const sessionList = sessions as { id: string; title: string }[];

  return (
    <DashboardShell>
      <PageHeader
        title="Candidates"
        description="Bulk import, enrollment, and candidate status tracking"
        breadcrumbs={[{ label: 'Candidates' }]}
      />

      <Card className="mb-6">
        <CardContent className="p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Upload className="h-4 w-4 text-muted-foreground" />
            <h3 className="font-semibold text-sm">Bulk import</h3>
          </div>
          <p className="text-xs text-muted-foreground">One candidate per line: <code>name,email@example.com</code> or just email</p>
          <textarea
            className="w-full min-h-[100px] rounded-md border border-input bg-background px-3 py-2 text-sm font-mono"
            placeholder="Priya Sharma, priya@example.com&#10;arjun@example.com"
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
          />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => importMut.mutate()} disabled={!importText || importMut.isPending}>
              Import candidates
            </Button>
            {sessionList[0] && (
              <Button variant="outline" size="sm" onClick={() => enrollMut.mutate(sessionList[0].id)} disabled={!importText}>
                Enroll to {sessionList[0].title}
              </Button>
            )}
          </div>
          {importResult && <p className="text-sm text-success">{importResult}</p>}
        </CardContent>
      </Card>

      <Card className="mb-6">
        <CardContent className="p-6 space-y-3">
          <h3 className="font-semibold text-sm">Batches</h3>
          <div className="flex flex-wrap gap-2">
            {(batches as BatchRow[]).map((b) => (
              <Badge key={b.id} variant="outline">{b.name}{b.code ? ` (${b.code})` : ''} · {b._count.users}</Badge>
            ))}
          </div>
          <div className="flex gap-2">
            <Input placeholder="Batch name" value={batchName} onChange={(e) => setBatchName(e.target.value)} />
            <Input placeholder="Code" className="w-28" value={batchCode} onChange={(e) => setBatchCode(e.target.value)} />
            <Button size="sm" onClick={() => batchMut.mutate()} disabled={!batchName}>Create batch</Button>
          </div>
        </CardContent>
      </Card>

      <DataTable
        loading={isLoading}
        data={rows}
        columns={[
          { key: 'name', header: 'Name', cell: (r) => <span className="font-medium">{r.name}</span> },
          { key: 'email', header: 'Email', cell: (r) => <span className="text-muted-foreground">{r.email}</span> },
          {
            key: 'batch',
            header: 'Batch',
            cell: (r) => (
              <select
                className="text-xs border rounded px-2 py-1 bg-background"
                value={r.batchId || ''}
                onChange={(e) => assignMut.mutate({ id: r.id, batchId: e.target.value || null, departmentId: r.departmentId })}
              >
                <option value="">—</option>
                {(batches as BatchRow[]).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            ),
          },
          {
            key: 'dept',
            header: 'Department',
            cell: (r) => (
              <select
                className="text-xs border rounded px-2 py-1 bg-background"
                value={r.departmentId || ''}
                onChange={(e) => assignMut.mutate({ id: r.id, departmentId: e.target.value || null, batchId: r.batchId })}
              >
                <option value="">—</option>
                {(departments as DepartmentRow[]).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            ),
          },
          { key: 'enrollments', header: 'Enrollments', cell: (r) => r._count.enrollments },
          { key: 'attempts', header: 'Attempts', cell: (r) => r._count.attempts },
          {
            key: 'status',
            header: 'Status',
            cell: (r) => <Badge variant={r.isActive ? 'success' : 'secondary'}>{r.isActive ? 'Active' : 'Inactive'}</Badge>,
          },
          {
            key: 'actions',
            header: '',
            cell: (r) => (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => toggleMut.mutate({ id: r.id, isActive: !r.isActive })}
              >
                {r.isActive ? <UserX className="h-4 w-4" /> : <UserCheck className="h-4 w-4" />}
              </Button>
            ),
          },
        ]}
        toolbar={<span className="text-sm font-semibold">{rows.length} candidates</span>}
      />
    </DashboardShell>
  );
}
