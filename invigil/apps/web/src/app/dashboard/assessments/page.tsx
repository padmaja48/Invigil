'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CheckCircle2, Code2, FileQuestion, Layers3, Plus, Trash2 } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';
import { DashboardShell } from '@/components/layout/dashboard-shell';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent } from '@/components/ui/card';
import { DataTable } from '@/components/dashboard/data-table';

export default function AssessmentsPage() {
  const { token } = useAuth();
  const router = useRouter();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    title: '',
    description: '',
    durationMins: 60,
    examType: 'DSA',
    passingScore: 60,
  });

  const { data: assessments = [], isLoading, error: listError } = useQuery({
    queryKey: ['assessments'],
    queryFn: () => api.assessments(token!),
    enabled: !!token,
  });

  const createMut = useMutation({
    mutationFn: () => {
      setError(null);
      const initialQuestionType = form.examType === 'DSA' ? 'CODING' : form.examType === 'SQL' ? 'SQL' : 'MCQ';
      return api.createAssessment(token!, {
        title: form.title,
        description: form.description || null,
        durationMins: form.durationMins,
        passingScore: form.passingScore,
        languages: ['en'],
        proctoringLevel: 'high',
        published: false,
        lockdownRules: {
          requireIdentity: true,
          requireEnvironmentScan: true,
          lockdownBrowser: true,
          preventTabSwitch: true,
          copyPasteBlocked: true,
          fullScreen: true,
        },
        shuffleQuestions: true,
        shuffleOptions: true,
        maxAttempts: 1,
        practiceMode: false,
        negativeMarking: 0,
      }).then((assessment) => ({ assessment, initialQuestionType }));
    },
    onSuccess: (a) => {
      qc.invalidateQueries({ queryKey: ['assessments'] });
      setOpen(false);
      const skill = form.examType === 'DSA' ? 'DSA' : form.examType === 'SQL' ? 'SQL' : 'General';
      router.push(`/dashboard/assessments/${a.assessment.id}?tab=questions&openQuestion=1&questionType=${a.initialQuestionType}&skill=${encodeURIComponent(skill)}`);
    },
    onError: (err) => {
      setError(err instanceof Error ? err.message : 'Could not create assessment');
    },
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => api.deleteAssessment(token!, id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['assessments'] }),
  });

  return (
    <DashboardShell>
      <PageHeader
        title="Assessments"
        description="Create and manage hiring assessments, coding tests, and certification exams"
        breadcrumbs={[{ label: 'Assessments' }]}
        actions={
          <Button size="sm" onClick={() => setOpen(true)}>
            <Plus className="h-4 w-4 mr-1.5" /> New assessment
          </Button>
        }
      />

      {listError && (
        <div className="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {listError instanceof Error ? listError.message : 'Could not load assessments'}
        </div>
      )}

      {open && (
        <Card className="mb-6">
          <CardContent className="p-6 space-y-4">
            <div>
              <h2 className="text-lg font-semibold">Create exam</h2>
              <p className="text-sm text-muted-foreground">Choose the exam style first, then add questions, options, answers, schedule, and proctoring.</p>
            </div>
            <div className="grid gap-3 md:grid-cols-4">
              {[
                { id: 'DSA', label: 'DSA coding', icon: Code2, description: 'Problem, level, template, tests' },
                { id: 'MCQ', label: 'MCQ quiz', icon: FileQuestion, description: 'Question, 4 options, answer' },
                { id: 'SQL', label: 'SQL test', icon: Layers3, description: 'Schema and expected query' },
                { id: 'MIXED', label: 'Mixed exam', icon: CheckCircle2, description: 'Combine all question types' },
              ].map((type) => {
                const Icon = type.icon;
                const active = form.examType === type.id;
                return (
                  <button
                    key={type.id}
                    type="button"
                    className={`rounded-xl border p-4 text-left transition-colors ${
                      active ? 'border-orange-500 bg-orange-50 text-orange-700' : 'border-border/80 hover:bg-muted/50'
                    }`}
                    onClick={() => setForm({ ...form, examType: type.id })}
                  >
                    <Icon className="mb-3 h-5 w-5" />
                    <span className="block text-sm font-semibold">{type.label}</span>
                    <span className="mt-1 block text-xs text-muted-foreground">{type.description}</span>
                  </button>
                );
              })}
            </div>
            <div className="space-y-1.5">
              <Label>Exam title</Label>
              <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. DSA Fundamentals" />
            </div>
            <div className="space-y-1.5">
              <Label>Description</Label>
              <Input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Optional description" />
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Duration (minutes)</Label>
                <Input type="number" min={1} value={form.durationMins} onChange={(e) => setForm({ ...form, durationMins: Number(e.target.value) })} />
              </div>
              <div className="space-y-1.5">
                <Label>Pass mark (%)</Label>
                <Input type="number" min={0} max={100} value={form.passingScore} onChange={(e) => setForm({ ...form, passingScore: Number(e.target.value) })} />
              </div>
            </div>
            {error && <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
            <div className="flex gap-2">
              <Button onClick={() => createMut.mutate()} disabled={!token || !form.title.trim() || createMut.isPending}>
                {createMut.isPending ? 'Creating...' : 'Create and add questions'}
              </Button>
              <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            </div>
          </CardContent>
        </Card>
      )}

      <DataTable
        loading={isLoading}
        data={assessments}
        columns={[
          {
            key: 'title',
            header: 'Assessment',
            cell: (r) => (
              <Link href={`/dashboard/assessments/${r.id}`} className="font-medium hover:text-primary">
                {r.title}
              </Link>
            ),
          },
          { key: 'questions', header: 'Questions', cell: (r) => r._count.questions },
          { key: 'sessions', header: 'Sessions', cell: (r) => r._count.sessions },
          { key: 'duration', header: 'Duration', cell: (r) => <span className="text-muted-foreground">{r.durationMins} min</span> },
          {
            key: 'status',
            header: 'Status',
            cell: (r) => <Badge variant={r.published ? 'success' : 'secondary'}>{r.published ? 'Published' : 'Draft'}</Badge>,
          },
          {
            key: 'actions',
            header: '',
            cell: (r) => (
              <div className="flex gap-1">
                <Link href={`/dashboard/assessments/${r.id}`}>
                  <Button variant="ghost" size="sm">Edit</Button>
                </Link>
                <Button variant="ghost" size="sm" onClick={() => deleteMut.mutate(r.id)}>
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              </div>
            ),
          },
        ]}
        toolbar={<span className="text-sm font-semibold">{assessments.length} assessments</span>}
      />
    </DashboardShell>
  );
}
