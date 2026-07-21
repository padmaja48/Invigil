'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/lib/auth';
import { api, AssessmentSummary } from '@/lib/api';
import { DashboardShell } from '@/components/layout/dashboard-shell';
import { PageHeader } from '@/components/layout/page-header';
import { StatCard } from '@/components/dashboard/stat-card';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export default function AnalyticsPage() {
  const { token } = useAuth();
  const [assessmentId, setAssessmentId] = useState('');
  const { data, isLoading } = useQuery({
    queryKey: ['analytics-overview'],
    queryFn: () => api.analyticsOverview(token!),
    enabled: !!token,
  });

  const { data: assessments = [] } = useQuery({
    queryKey: ['assessments'],
    queryFn: () => api.assessments(token!),
    enabled: !!token,
  });

  const assessmentRows = assessments as AssessmentSummary[];
  const selectedAssessmentId = assessmentId || assessmentRows[0]?.id || '';
  const { data: itemAnalysis, refetch: refetchItems } = useQuery({
    queryKey: ['assessment-item-analysis', selectedAssessmentId],
    queryFn: () => api.assessmentItemAnalysis(token!, selectedAssessmentId),
    enabled: !!token && !!selectedAssessmentId,
  });

  const maxBucket = Math.max(1, ...(data?.scoreDistribution.map((b) => b.count) ?? [1]));
  const scatterItems = itemAnalysis?.items.filter((item) => item.difficultyIndex != null && item.discriminationIndex != null) ?? [];

  return (
    <DashboardShell>
      <PageHeader
        title="Analytics"
        description="Score distribution, integrity breakdown, and submission trends"
        breadcrumbs={[{ label: 'Analytics' }]}
      />

      {isLoading && <div className="h-40 rounded-xl border animate-pulse bg-card" />}

      {data && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4 mb-6">
            <StatCard title="Avg score" value={`${data.avgScore}%`} trend="neutral" />
            <StatCard title="Pass rate" value={`${data.passRate}%`} trend="up" />
            <StatCard title="Completion" value={`${data.completionRate}%`} trend="neutral" />
            <StatCard title="Integrity alerts" value={data.integrityAlerts} trend="down" />
          </div>

          <div className="grid gap-4 lg:grid-cols-2 mb-6">
            <Card>
              <CardHeader><CardTitle className="text-base">Score distribution</CardTitle></CardHeader>
              <CardContent>
                <div className="flex items-end gap-2 h-36">
                  {data.scoreDistribution.map((b) => (
                    <div key={b.range} className="flex-1 flex flex-col items-center gap-1">
                      <div
                        className="w-full rounded-t-sm bg-primary/20 hover:bg-primary/30 transition-colors"
                        style={{ height: `${(b.count / maxBucket) * 100}%`, minHeight: b.count ? 8 : 2 }}
                      />
                      <span className="text-[10px] text-muted-foreground">{b.range}</span>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle className="text-base">Proctoring events</CardTitle></CardHeader>
              <CardContent className="space-y-2">
                {data.proctorBreakdown.length === 0 && <p className="text-sm text-muted-foreground">No events yet</p>}
                {data.proctorBreakdown.map((e) => (
                  <div key={e.type} className="flex items-center justify-between text-sm">
                    <span className="capitalize">{e.type.replace(/_/g, ' ')}</span>
                    <Badge variant="secondary">{e.count}</Badge>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader><CardTitle className="text-base">Recent submissions</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              {data.recentSubmissions.map((s) => (
                <div key={s.id} className="flex items-center justify-between text-sm border-b border-border/60 pb-2 last:border-0">
                  <div>
                    <p className="font-medium">{s.candidate}</p>
                    <p className="text-xs text-muted-foreground">{s.assessment}</p>
                  </div>
                  <div className="text-right">
                    <p>{s.score != null && s.maxScore != null ? `${s.score}/${s.maxScore}` : 'Pending'}</p>
                    <p className="text-xs text-muted-foreground">Integrity {Math.round(s.integrity)}%</p>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card className="mt-6">
            <CardHeader className="flex-row items-center justify-between gap-3">
              <CardTitle className="text-base">Item analysis</CardTitle>
              <div className="flex items-center gap-2">
                <select
                  className="h-9 max-w-64 rounded-md border border-input bg-background px-2 text-xs"
                  value={selectedAssessmentId}
                  onChange={(e) => setAssessmentId(e.target.value)}
                >
                  {assessmentRows.map((assessment) => (
                    <option key={assessment.id} value={assessment.id}>{assessment.title}</option>
                  ))}
                </select>
                {selectedAssessmentId && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={async () => {
                      await api.recomputeAssessmentRanks(token!, selectedAssessmentId);
                      refetchItems();
                    }}
                  >
                    Recompute
                  </Button>
                )}
              </div>
            </CardHeader>
            <CardContent className="space-y-6">
              {!selectedAssessmentId && <p className="text-sm text-muted-foreground">No assessments available</p>}
              {itemAnalysis && (
                <>
                  <div className="text-sm text-muted-foreground">
                    {itemAnalysis.submittedAttempts} submitted attempts · {itemAnalysis.items.length} items
                  </div>
                  <div className="relative h-72 rounded-lg border bg-muted/20 p-4">
                    <div className="absolute bottom-4 left-4 right-4 h-px bg-border" />
                    <div className="absolute bottom-4 left-4 top-4 w-px bg-border" />
                    <div className="absolute bottom-1 left-1/2 -translate-x-1/2 text-[10px] text-muted-foreground">Difficulty index</div>
                    <div className="absolute left-1 top-1/2 -translate-y-1/2 -rotate-90 text-[10px] text-muted-foreground">Discrimination</div>
                    {scatterItems.length === 0 && (
                      <div className="flex h-full items-center justify-center text-sm text-muted-foreground">No scored item data yet</div>
                    )}
                    {scatterItems.map((item) => {
                      const left = 4 + ((item.difficultyIndex ?? 0) / 100) * 88;
                      const top = 50 - ((item.discriminationIndex ?? 0) / 2) * 88;
                      return (
                        <div
                          key={item.questionId}
                          title={`Q${item.orderIndex}: ${item.prompt}`}
                          className="absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary shadow-soft"
                          style={{ left: `${left}%`, top: `${Math.max(4, Math.min(96, top))}%` }}
                        />
                      );
                    })}
                  </div>
                  <div className="overflow-auto rounded-lg border">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-muted text-muted-foreground">
                        <tr>
                          <th className="p-2">Item</th>
                          <th className="p-2">Type</th>
                          <th className="p-2">% correct</th>
                          <th className="p-2">Difficulty</th>
                          <th className="p-2">Discrimination</th>
                          <th className="p-2">Avg time</th>
                        </tr>
                      </thead>
                      <tbody>
                        {itemAnalysis.items.map((item) => (
                          <tr key={item.questionId} className="border-t">
                            <td className="max-w-md p-2">
                              <span className="font-medium">Q{item.orderIndex}</span>
                              <span className="ml-2 text-muted-foreground line-clamp-1">{item.prompt}</span>
                            </td>
                            <td className="p-2"><Badge variant="outline">{item.type}</Badge></td>
                            <td className="p-2">{item.percentCorrect == null ? '—' : `${item.percentCorrect}%`}</td>
                            <td className="p-2">{item.difficultyIndex == null ? '—' : item.difficultyIndex}</td>
                            <td className="p-2">{item.discriminationIndex == null ? '—' : item.discriminationIndex}</td>
                            <td className="p-2">{item.averageTimeSpentSeconds == null ? '—' : `${item.averageTimeSpentSeconds}s`}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </DashboardShell>
  );
}
