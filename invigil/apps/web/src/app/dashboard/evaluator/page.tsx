'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/lib/auth';
import { api, GradingTaskDetail, GradingTaskRow } from '@/lib/api';
import { DashboardShell } from '@/components/layout/dashboard-shell';
import { PageHeader } from '@/components/layout/page-header';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { EmptyState } from '@/components/dashboard/empty-state';
import { ClipboardList } from 'lucide-react';

export default function EvaluatorDashboard() {
  const { token } = useAuth();
  const qc = useQueryClient();
  const [gradingId, setGradingId] = useState<string | null>(null);
  const [score, setScore] = useState('');
  const [feedback, setFeedback] = useState('');

  const { data: queue = [], isLoading } = useQuery({
    queryKey: ['grading-queue'],
    queryFn: () => api.gradingQueue(token!),
    enabled: !!token,
  });

  const { data: taskDetail } = useQuery({
    queryKey: ['grading-task', gradingId],
    queryFn: () => api.gradingTask(token!, gradingId!),
    enabled: !!token && !!gradingId,
  });

  const gradeMut = useMutation({
    mutationFn: () => api.submitGrade(token!, gradingId!, Number(score), feedback || undefined),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['grading-queue'] });
      setGradingId(null);
      setScore('');
      setFeedback('');
    },
  });

  const tasks = queue as GradingTaskRow[];
  const detail = taskDetail as GradingTaskDetail | undefined;

  function formatAnswer(value: unknown) {
    if (value == null) return 'No answer submitted';
    if (typeof value === 'string') return value;
    return JSON.stringify(value, null, 2);
  }

  return (
    <DashboardShell>
      <PageHeader
        title="Grading Queue"
        description="Review essay, coding, and SQL submissions"
        breadcrumbs={[{ label: 'Grading' }]}
        actions={<Badge variant="warning">{tasks.length} pending</Badge>}
      />

      {isLoading && <div className="h-32 rounded-xl border animate-pulse bg-card" />}

      {!isLoading && tasks.length === 0 && (
        <Card>
          <EmptyState
            icon={ClipboardList}
            title="Queue is empty"
            description="All submissions have been evaluated. New essay submissions appear here after candidates submit."
          />
        </Card>
      )}

      <div className="space-y-3">
        {tasks.map((item) => (
          <Card key={item.id} className="hover:shadow-elevated transition-shadow">
            <CardContent className="p-5 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="font-medium">{item.result.attempt.candidate.name}</p>
                <p className="text-sm text-muted-foreground">
                  {item.result.attempt.session.assessment.title} · {item.question.type}
                </p>
                <p className="text-xs text-muted-foreground mt-1 line-clamp-1">{item.question.prompt}</p>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <Badge variant="outline">{item.question.points} pts max</Badge>
                <Button size="sm" className="rounded-lg" onClick={() => { setGradingId(item.id); setScore(''); setFeedback(''); }}>
                  Grade
                </Button>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {gradingId && detail && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <Card className="w-full max-w-2xl max-h-[90vh] overflow-hidden flex flex-col">
            <CardContent className="p-6 space-y-4 overflow-y-auto flex-1">
              <div>
                <h3 className="font-semibold">{detail.result.attempt.candidate.name}</h3>
                <p className="text-sm text-muted-foreground">{detail.question.type} · {detail.question.points} points</p>
              </div>
              <div>
                <Label className="text-xs text-muted-foreground">Question</Label>
                <p className="text-sm mt-1">{detail.question.prompt}</p>
              </div>
              <div>
                <Label className="text-xs text-muted-foreground">Candidate answer</Label>
                <pre className="mt-1 p-4 rounded-lg bg-muted text-sm whitespace-pre-wrap font-mono max-h-48 overflow-y-auto">
                  {formatAnswer(detail.answer?.value)}
                </pre>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label>Score (0–{detail.question.points})</Label>
                  <Input type="number" min={0} max={detail.question.points} value={score} onChange={(e) => setScore(e.target.value)} />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>Feedback (optional)</Label>
                <textarea
                  className="w-full min-h-[80px] rounded-md border border-input bg-background px-3 py-2 text-sm"
                  value={feedback}
                  onChange={(e) => setFeedback(e.target.value)}
                  placeholder="Comments for the candidate..."
                />
              </div>
            </CardContent>
            <div className="p-4 border-t flex gap-2">
              <Button
                className="flex-1"
                disabled={score === '' || gradeMut.isPending}
                onClick={() => gradeMut.mutate()}
              >
                Submit grade
              </Button>
              <Button variant="outline" onClick={() => setGradingId(null)}>Cancel</Button>
            </div>
          </Card>
        </div>
      )}
    </DashboardShell>
  );
}
