'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Pause,
  MessageSquare,
  AlertTriangle,
  User,
  Play,
} from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { api, LiveSession } from '@/lib/api';
import { joinSession } from '@/lib/socket';
import { DashboardShell } from '@/components/layout/dashboard-shell';
import { PageHeader } from '@/components/layout/page-header';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

type Alert = { type: string; reason?: string; attemptId?: string; time: string };

export default function InvigilatorPage() {
  const { token } = useAuth();
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);

  const { data: sessions = [] } = useQuery({
    queryKey: ['sessions'],
    queryFn: () => api.sessions(token!),
    enabled: !!token,
  });

  const sessionList = sessions as { id: string; title: string; status: string }[];

  useEffect(() => {
    if (!sessionId && sessionList.length) setSessionId(sessionList[0].id);
  }, [sessionList, sessionId]);

  const { data: live, refetch } = useQuery({
    queryKey: ['session-live', sessionId],
    queryFn: () => api.sessionLive(token!, sessionId!),
    enabled: !!token && !!sessionId,
    refetchInterval: 10000,
  });

  const interveneMut = useMutation({
    mutationFn: ({ attemptId, action }: { attemptId: string; action: string }) =>
      api.intervene(token!, attemptId, action),
    onSuccess: () => refetch(),
  });

  useEffect(() => {
    if (!token || !sessionId) return;
    const socket = joinSession(token, sessionId);
    const handler = (ev: { type: string; reason: string; attemptId: string }) => {
      setAlerts((prev) => [
        { type: ev.type, reason: ev.reason, attemptId: ev.attemptId, time: new Date().toLocaleTimeString() },
        ...prev,
      ].slice(0, 30));
    };
    socket.on('proctor:event', handler);
    return () => { socket.off('proctor:event', handler); };
  }, [token, sessionId]);

  const liveSession = live as LiveSession | undefined;
  const attempts = liveSession?.attempts ?? [];
  const selected = attempts.find((a) => a.id === selectedId) ?? attempts[0];

  useEffect(() => {
    if (attempts.length && !selectedId) setSelectedId(attempts[0].id);
  }, [attempts, selectedId]);

  function act(action: string) {
    if (!selected) return;
    interveneMut.mutate({ attemptId: selected.id, action });
  }

  return (
    <DashboardShell>
      <PageHeader
        title="Live Invigilation"
        description="Real-time candidate monitoring with AI alerts and exam controls"
        breadcrumbs={[{ label: 'Invigilation' }]}
        actions={
          <>
            {sessionList.length > 1 && (
              <select
                className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                value={sessionId ?? ''}
                onChange={(e) => { setSessionId(e.target.value); setSelectedId(null); }}
              >
                {sessionList.map((s) => (
                  <option key={s.id} value={s.id}>{s.title}</option>
                ))}
              </select>
            )}
            <Badge variant="live">{liveSession?.status === 'LIVE' ? 'LIVE' : liveSession?.status ?? '—'}</Badge>
          </>
        }
      />

      {liveSession ? (
        <div className="grid gap-6 xl:grid-cols-4">
          <div className="xl:col-span-3 space-y-6">
            <Card className="overflow-hidden">
              <CardHeader className="pb-3">
                <CardTitle className="text-base">{liveSession.title}</CardTitle>
                <p className="text-sm text-muted-foreground">
                  {attempts.filter((a) => a.status === 'IN_PROGRESS').length} active · {attempts.length} total
                </p>
              </CardHeader>
              <CardContent>
                {attempts.length === 0 ? (
                  <p className="text-sm text-muted-foreground py-8 text-center">No attempts started yet</p>
                ) : (
                  <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
                    {attempts.map((a) => (
                      <motion.button
                        key={a.id}
                        type="button"
                        onClick={() => setSelectedId(a.id)}
                        whileHover={{ scale: 1.02 }}
                        className={`relative aspect-video rounded-xl border-2 overflow-hidden transition-colors ${
                          selected?.id === a.id ? 'border-primary ring-2 ring-primary/20' : 'border-border'
                        } ${a.events.length ? 'border-warning' : ''}`}
                      >
                        <div className="absolute inset-0 bg-gradient-to-br from-muted to-muted/50 flex items-center justify-center">
                          <User className="h-8 w-8 text-muted-foreground/50" />
                        </div>
                        <div className="absolute bottom-0 inset-x-0 glass px-2 py-1.5 flex items-center justify-between">
                          <span className="text-[11px] font-medium truncate">{a.candidate.name}</span>
                          {a.events.length > 0 && <AlertTriangle className="h-3 w-3 text-warning shrink-0" />}
                        </div>
                        {a.status === 'IN_PROGRESS' && (
                          <span className="absolute top-2 left-2 h-2 w-2 rounded-full bg-success animate-pulse" />
                        )}
                        <Badge className="absolute top-2 right-2 text-[9px]" variant="secondary">{a.status}</Badge>
                      </motion.button>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            {selected && (
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">{selected.candidate.name}</CardTitle>
                  <p className="text-xs text-muted-foreground">
                    Integrity {Math.round(selected.integrityScore)}%
                    {selected.proctorMessage && ` · ${selected.proctorMessage}`}
                  </p>
                </CardHeader>
              </Card>
            )}
          </div>

          <div className="space-y-4">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-sm flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-warning" /> AI Alerts
                </CardTitle>
              </CardHeader>
              <CardContent className="max-h-72 overflow-y-auto space-y-2">
                <AnimatePresence>
                  {alerts.length === 0 && (
                    <p className="text-sm text-muted-foreground py-4 text-center">No alerts yet</p>
                  )}
                  {alerts.map((a, i) => (
                    <motion.div key={i} initial={{ opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }} className="rounded-lg border p-3 text-sm">
                      <div className="flex items-center justify-between mb-1">
                        <Badge variant="warning">{a.type}</Badge>
                        <span className="text-[10px] text-muted-foreground">{a.time}</span>
                      </div>
                      <p className="text-muted-foreground text-xs">{a.reason}</p>
                    </motion.div>
                  ))}
                </AnimatePresence>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-3"><CardTitle className="text-sm">Exam controls</CardTitle></CardHeader>
              <CardContent className="grid grid-cols-2 gap-2">
                <Button variant="outline" size="sm" disabled={!selected} onClick={() => act('warn')}>Warn</Button>
                <Button variant="outline" size="sm" disabled={!selected} onClick={() => act('pause')}>
                  <Pause className="h-3 w-3 mr-1" /> Pause
                </Button>
                <Button variant="outline" size="sm" disabled={!selected} onClick={() => act('resume')}>
                  <Play className="h-3 w-3 mr-1" /> Resume
                </Button>
                <Button variant="destructive" size="sm" disabled={!selected} onClick={() => act('disqualify')}>Disqualify</Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-3"><CardTitle className="text-sm">Broadcast</CardTitle></CardHeader>
              <CardContent>
                <Button variant="outline" size="sm" className="w-full" disabled={!selected} onClick={() => act('warn')}>
                  <MessageSquare className="h-4 w-4 mr-1.5" /> Send warning
                </Button>
              </CardContent>
            </Card>
          </div>
        </div>
      ) : (
        <Card><CardContent className="py-16 text-center text-muted-foreground">No sessions scheduled</CardContent></Card>
      )}
    </DashboardShell>
  );
}
