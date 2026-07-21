'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { motion } from 'framer-motion';
import { BarChart3, CheckCircle2, Clock, Download, ExternalLink, Shield } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';
import { DashboardShell } from '@/components/layout/dashboard-shell';
import { PageHeader } from '@/components/layout/page-header';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/dashboard/empty-state';

type ResultRow = {
  id: string;
  submittedAt: string;
  integrityScore: number;
  session: { title: string; assessment: { title: string; durationMins: number } };
  result: {
    id: string;
    status: string;
    totalScore: number | null;
    maxScore: number | null;
    autoScore: number | null;
    publishedAt: string | null;
  } | null;
};

export default function CandidateResultsPage() {
  const { token } = useAuth();
  const { data: results = [], isLoading } = useQuery({
    queryKey: ['my-results'],
    queryFn: () => api.myResults(token!) as Promise<ResultRow[]>,
    enabled: !!token,
  });

  const { data: certificates = [] } = useQuery({
    queryKey: ['my-certificates'],
    queryFn: () => api.myCertificates(token!),
    enabled: !!token,
  });

  const certByResult = new Map(
    certificates.map((c) => [c.id, c.certificateUrl]),
  );

  function verifyUrl(code: string) {
    if (typeof window === 'undefined') return `/certificates/verify/${code}`;
    return `${window.location.origin}/certificates/verify/${code}`;
  }

  function downloadUrl(code: string) {
    return `/api/v1/certificates/${code}/download`;
  }

  return (
    <DashboardShell>
      <PageHeader
        title="My Results"
        description="Scores and integrity reports for completed assessments"
        breadcrumbs={[
          { label: 'My Exams', href: '/dashboard/candidate' },
          { label: 'Results' },
        ]}
        actions={
          <Link href="/dashboard/candidate">
            <Button variant="outline" size="sm">Back to exams</Button>
          </Link>
        }
      />

      {isLoading && (
        <div className="grid gap-4 md:grid-cols-2">
          {[1, 2].map((i) => (
            <div key={i} className="h-36 rounded-xl border bg-card animate-pulse" />
          ))}
        </div>
      )}

      {!isLoading && results.length === 0 && (
        <Card>
          <EmptyState
            icon={BarChart3}
            title="No results yet"
            description="Complete an assessment to see your scores and integrity report here."
            action={{ label: 'View my exams', href: '/dashboard/candidate' }}
          />
        </Card>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {results.map((row, i) => {
          const score = row.result?.totalScore ?? row.result?.autoScore;
          const max = row.result?.maxScore;
          const published = row.result?.status === 'PUBLISHED';
          const certCode = row.result?.id ? certByResult.get(row.result.id) : null;
          return (
            <motion.div
              key={row.id}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.05 }}
            >
              <Card className="hover:shadow-elevated transition-shadow">
                <CardContent className="p-6 space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="font-semibold truncate">{row.session.assessment.title}</h3>
                      <p className="text-sm text-muted-foreground truncate">{row.session.title}</p>
                    </div>
                    <Badge variant={published ? 'success' : 'warning'}>
                      {published ? 'Published' : 'Pending review'}
                    </Badge>
                  </div>

                  <div className="grid grid-cols-2 gap-3 text-sm">
                    <div className="rounded-lg border p-3">
                      <p className="text-muted-foreground text-xs mb-1">Score</p>
                      <p className="font-semibold text-lg">
                        {score != null && max != null ? `${score} / ${max}` : '—'}
                      </p>
                    </div>
                    <div className="rounded-lg border p-3">
                      <p className="text-muted-foreground text-xs mb-1 flex items-center gap-1">
                        <Shield className="h-3 w-3" /> Integrity
                      </p>
                      <p className="font-semibold text-lg">{Math.round(row.integrityScore)}%</p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                    <span className="flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      Submitted {new Date(row.submittedAt).toLocaleString()}
                    </span>
                    {published && (
                      <span className="flex items-center gap-1 text-success">
                        <CheckCircle2 className="h-3 w-3" /> Finalized
                      </span>
                    )}
                  </div>

                  {published && certCode && (
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="outline" asChild>
                        <a href={verifyUrl(certCode)} target="_blank" rel="noreferrer">
                          <ExternalLink className="h-3.5 w-3.5 mr-1.5" /> Verify
                        </a>
                      </Button>
                      <Button size="sm" variant="outline" asChild>
                        <a href={downloadUrl(certCode)}>
                          <Download className="h-3.5 w-3.5 mr-1.5" /> PDF
                        </a>
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>
            </motion.div>
          );
        })}
      </div>
    </DashboardShell>
  );
}
