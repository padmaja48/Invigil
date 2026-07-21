'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Clock, Loader2, Users, DoorOpen, CheckCircle2 } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ExamFlowShell } from '@/components/exam/exam-flow-shell';

export default function WaitingRoomPage() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const { token, user } = useAuth();
  const router = useRouter();
  const [status, setStatus] = useState<'loading' | 'waiting' | 'admitted'>('loading');
  const [sessionTitle, setSessionTitle] = useState('');
  const [startsAt, setStartsAt] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!user) router.replace('/login');
  }, [user, router]);

  useEffect(() => {
    if (!token || !sessionId) return;

    api.precheckStatus(token, sessionId).then((s) => {
      if (s.requirePrecheck && !s.passed) {
        router.replace(`/exam/${sessionId}/precheck`);
        return;
      }
      if (s.admittedAt) {
        setStatus('admitted');
        setSessionTitle(String(s.sessionTitle || ''));
        return;
      }
      return api.joinWaitingRoom(token, sessionId);
    }).then((join) => {
      if (!join) return;
      setSessionTitle(join.sessionTitle || 'Exam session');
      setStartsAt(join.startsAt || null);
      if (join.status === 'admitted') setStatus('admitted');
      else setStatus('waiting');
    }).catch((e) => setError(e instanceof Error ? e.message : 'Could not join waiting room'));

    const socket = getSocket(token);
    const onAdmitted = (msg: { sessionId: string }) => {
      if (msg.sessionId === sessionId) setStatus('admitted');
    };
    socket.on('waiting:admitted', onAdmitted);
    return () => { socket.off('waiting:admitted', onAdmitted); };
  }, [token, sessionId, router]);

  if (status === 'loading') {
    return (
      <div className="exam-flow-bg flex min-h-screen items-center justify-center">
        <Loader2 className="h-9 w-9 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <ExamFlowShell
      title={sessionTitle || 'Exam waiting room'}
      description="Please stay on this page. Your invigilator will admit you when the session opens."
      steps={[
        { label: 'Pre-check', done: true },
        { label: 'Waiting room', active: status === 'waiting', done: status === 'admitted' },
        { label: 'Exam', active: status === 'admitted' },
      ]}
    >
      <div className="p-8 text-center space-y-6">
        {startsAt && (
          <p className="text-sm text-muted-foreground inline-flex items-center justify-center gap-1.5">
            <Clock className="h-4 w-4" />
            Scheduled {new Date(startsAt).toLocaleString()}
          </p>
        )}

        <AnimatePresence mode="wait">
          {status === 'waiting' ? (
            <motion.div
              key="waiting"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              className="flex flex-col items-center gap-4 py-4"
            >
              <div className="relative">
                <div className="flex h-20 w-20 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                  <Users className="h-10 w-10" />
                </div>
                <span className="absolute -top-1 -right-1 status-dot status-dot-live" />
              </div>
              <Badge variant="secondary" className="px-3 py-1">Waiting for invigilator</Badge>
              <p className="text-sm text-muted-foreground max-w-xs leading-relaxed">
                Do not close this tab. Admission happens automatically when the invigilator opens the session.
              </p>
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </motion.div>
          ) : (
            <motion.div
              key="admitted"
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              className="flex flex-col items-center gap-4 py-4"
            >
              <div className="flex h-20 w-20 items-center justify-center rounded-2xl bg-success/10 text-success">
                <CheckCircle2 className="h-10 w-10" />
              </div>
              <p className="text-sm font-medium text-success">You have been admitted</p>
              <p className="text-sm text-muted-foreground max-w-xs">
                You may now enter the exam. Ensure your camera and microphone stay enabled.
              </p>
              <Button className="w-full h-11 rounded-xl gap-2" onClick={() => router.push(`/exam/${sessionId}`)}>
                <DoorOpen className="h-4 w-4" /> Enter exam
              </Button>
            </motion.div>
          )}
        </AnimatePresence>

        {error && (
          <p className="text-sm text-destructive rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2">{error}</p>
        )}

        <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => router.push('/dashboard/candidate')}>
          Back to dashboard
        </Button>
      </div>
    </ExamFlowShell>
  );
}
