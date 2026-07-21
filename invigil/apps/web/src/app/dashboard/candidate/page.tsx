'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { motion } from 'framer-motion';
import { Calendar, Clock, ArrowRight, ClipboardList } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';
import { DashboardShell } from '@/components/layout/dashboard-shell';
import { PageHeader } from '@/components/layout/page-header';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/dashboard/empty-state';

export default function CandidateDashboard() {
  const { token } = useAuth();
  const { data: sessions = [], isLoading } = useQuery({
    queryKey: ['my-sessions'],
    queryFn: () => api.mySessions(token!),
    enabled: !!token,
  });

  const enrollments = sessions as {
    session: { id: string; title: string; status: string; assessment: { title: string; durationMins: number } };
    attempt: { status: string; id: string } | null;
  }[];

  function examAction(e: (typeof enrollments)[number]) {
    const status = e.attempt?.status;
    if (status === 'SUBMITTED' || status === 'TERMINATED' || status === 'DISQUALIFIED') {
      return { href: '/dashboard/candidate/results', label: 'View results', variant: 'outline' as const };
    }
    if (status === 'IN_PROGRESS' || status === 'PAUSED') {
      return { href: `/exam/${e.session.id}`, label: 'Resume', variant: 'default' as const };
    }
    return {
      href: `/exam/${e.session.id}/precheck`,
      label: e.session.status === 'LIVE' ? 'Start' : 'Prepare',
      variant: 'default' as const,
    };
  }

  return (
    <DashboardShell>
      <PageHeader
        title="My Exams"
        description="Your scheduled assessments — click Start when you're ready"
        breadcrumbs={[{ label: 'My Exams' }]}
      />

      {isLoading && (
        <div className="grid gap-4 md:grid-cols-2">
          {[1, 2].map((i) => (
            <div key={i} className="h-40 rounded-xl border bg-card animate-pulse" />
          ))}
        </div>
      )}

      {!isLoading && enrollments.length === 0 && (
        <Card>
          <EmptyState
            icon={ClipboardList}
            title="No exams scheduled"
            description="You haven't been enrolled in any assessments yet. Check back later or contact your recruiter."
          />
        </Card>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {enrollments.map((e, i) => (
          <motion.div
            key={e.session.id}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.05 }}
          >
            <Card className="group hover:shadow-elevated transition-all duration-300 border-border/80 overflow-hidden">
              <div className="h-1 bg-gradient-to-r from-primary/80 via-primary/40 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
              <CardContent className="p-6">
                <div className="flex items-start justify-between gap-4">
                  <div className="space-y-3 flex-1 min-w-0">
                    <div>
                      <h3 className="font-semibold text-lg truncate">{e.session.assessment.title}</h3>
                      <p className="text-sm text-muted-foreground truncate">{e.session.title}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
                      <span className="flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5" /> {e.session.assessment.durationMins} min
                      </span>
                      <span className="flex items-center gap-1.5">
                        <Calendar className="h-3.5 w-3.5" /> Scheduled
                      </span>
                    </div>
                    <Badge variant={e.session.status === 'LIVE' ? 'live' : e.attempt?.status === 'SUBMITTED' ? 'success' : 'secondary'}>
                      {e.attempt?.status === 'SUBMITTED'
                        ? 'Completed'
                        : e.session.status === 'LIVE'
                          ? 'In progress'
                          : e.session.status}
                    </Badge>
                  </div>
                  {(() => {
                    const action = examAction(e);
                    return (
                      <Link href={action.href}>
                        <Button variant={action.variant} className="rounded-lg shrink-0 group-hover:gap-2 transition-all">
                          {action.label}
                          <ArrowRight className="h-4 w-4 opacity-0 -ml-2 group-hover:opacity-100 group-hover:ml-0 transition-all" />
                        </Button>
                      </Link>
                    );
                  })()}
                </div>
              </CardContent>
            </Card>
          </motion.div>
        ))}
      </div>
    </DashboardShell>
  );
}
