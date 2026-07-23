'use client';

import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Pause,
  MessageSquare,
  AlertTriangle,
  User,
  Play,
  Users,
  UserCheck,
  Camera,
  X,
  Clock,
  Loader2,
} from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { api, LiveSession, ProctorEventRow, WaitingCandidate } from '@/lib/api';
import { joinSession } from '@/lib/socket';
import { bindLiveMonitorViewer } from '@/lib/live-monitor';
import { LiveWebRtcViewer } from '@/lib/webrtc-live';
import { DashboardShell } from '@/components/layout/dashboard-shell';
import { PageHeader } from '@/components/layout/page-header';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

type Alert = {
  id: string;
  type: string;
  reason?: string;
  attemptId?: string;
  time: string;
  evidenceUrl?: string | null;
  audioEvidenceUrl?: string | null;
  aiScore?: number | null;
  severity?: string;
};

export default function InvigilatorPage() {
  const { token } = useAuth();
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [liveFrames, setLiveFrames] = useState<Record<string, string>>({});
  const [streamingAttempts, setStreamingAttempts] = useState<Set<string>>(new Set());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [snapshotAlert, setSnapshotAlert] = useState<Alert | null>(null);
  const [snapshotUrl, setSnapshotUrl] = useState<string | null>(null);
  const [snapshotAudioUrl, setSnapshotAudioUrl] = useState<string | null>(null);
  const [snapshotAiScore, setSnapshotAiScore] = useState<number | null>(null);
  const [snapshotLoading, setSnapshotLoading] = useState(false);
  const [accCandidate, setAccCandidate] = useState<WaitingCandidate | null>(null);
  const [accForm, setAccForm] = useState({ extraTimeMinutes: 0, extraTimePercent: 0, breaksAllowed: false, cameraExempt: false });
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const webrtcVideoRef = useRef<HTMLVideoElement>(null);
  const webrtcViewerRef = useRef<LiveWebRtcViewer | null>(null);
  const socketRef = useRef<ReturnType<typeof joinSession> | null>(null);
  const selectedIdRef = useRef<string | null>(null);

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

  const { data: waiting = [], refetch: refetchWaiting } = useQuery({
    queryKey: ['waiting-room', sessionId],
    queryFn: () => api.waitingRoom(token!, sessionId!),
    enabled: !!token && !!sessionId,
    refetchInterval: 5000,
  });

  const { data: sessionEvents = [] } = useQuery({
    queryKey: ['proctor-events', sessionId],
    queryFn: () => api.proctorSessionEvents(token!, sessionId!),
    enabled: !!token && !!sessionId,
    refetchInterval: 4000,
  });

  useEffect(() => {
    setAlerts([]);
  }, [sessionId]);

  useEffect(() => {
    if (!sessionEvents.length) return;
    setAlerts((prev) => {
      const existing = new Set(prev.map((a) => a.id));
      const seeded = (sessionEvents as ProctorEventRow[])
        .filter((e) => !existing.has(e.id))
        .map((e) => ({
          id: e.id,
          type: e.type,
          reason: e.reason,
          attemptId: e.attemptId,
          time: new Date(e.createdAt).toLocaleTimeString(),
          evidenceUrl: e.evidenceUrl,
          severity: e.severity,
        }));
      return [...seeded, ...prev].slice(0, 50);
    });
  }, [sessionEvents]);

  const interveneMut = useMutation({
    mutationFn: ({ attemptId, action }: { attemptId: string; action: string }) =>
      api.intervene(token!, attemptId, action),
    onSuccess: (result) => {
      setActionFeedback(result.feedback || `${result.action} sent`);
      refetch();
      window.setTimeout(() => setActionFeedback(null), 4000);
    },
    onError: (err: Error) => {
      setActionFeedback(err.message || 'Action failed');
      window.setTimeout(() => setActionFeedback(null), 4000);
    },
  });

  const admitMut = useMutation({
    mutationFn: (data: { candidateIds?: string[]; admitAll?: boolean }) =>
      api.admitCandidates(token!, sessionId!, data),
    onSuccess: () => refetchWaiting(),
  });

  const accommodationsMut = useMutation({
    mutationFn: () =>
      api.updateAccommodations(token!, sessionId!, accCandidate!.id, accForm),
    onSuccess: () => refetchWaiting(),
  });

  useEffect(() => {
    if (!token || !sessionId) return;
    const socket = joinSession(token, sessionId);
    socketRef.current = socket;

    const onProctorEvent = (ev: ProctorEventRow) => {
      setAlerts((prev) => [
        {
          id: ev.id,
          type: ev.type,
          reason: ev.reason,
          attemptId: ev.attemptId,
          time: new Date().toLocaleTimeString(),
          evidenceUrl: ev.evidenceUrl,
          severity: ev.severity,
        },
        ...prev.filter((a) => a.id !== ev.id),
      ].slice(0, 50));
    };

    const onAnalyzed = (ev: { eventId: string; attemptId: string; evidenceUrl?: string; audioEvidenceUrl?: string; aiScore?: number }) => {
      setAlerts((prev) =>
        prev.map((a) => (a.id === ev.eventId ? {
          ...a,
          evidenceUrl: ev.evidenceUrl ?? a.evidenceUrl,
          audioEvidenceUrl: ev.audioEvidenceUrl ?? a.audioEvidenceUrl,
          aiScore: ev.aiScore ?? a.aiScore,
        } : a)),
      );
    };

    const onWaitingUpdate = () => refetchWaiting();

    const onAttemptUpdated = (ev: { attemptId: string; status: string }) => {
      void refetch();
      const ended = ['SUBMITTED', 'DISQUALIFIED', 'TERMINATED'].includes(ev.status);
      if (!ended) return;
      setLiveFrames((prev) => {
        const next = { ...prev };
        delete next[ev.attemptId];
        return next;
      });
      setStreamingAttempts((prev) => {
        const next = new Set(prev);
        next.delete(ev.attemptId);
        return next;
      });
      if (selectedIdRef.current === ev.attemptId) {
        webrtcViewerRef.current?.stop();
      }
    };

    socket.on('proctor:event', onProctorEvent);
    socket.on('proctor:analyzed', onAnalyzed);
    socket.on('waiting:joined', onWaitingUpdate);
    socket.on('waiting:updated', onWaitingUpdate);
    socket.on('attempt:updated', onAttemptUpdated);

    const unbindLive = bindLiveMonitorViewer(socket, {
      onFrame: (ev) => {
        setLiveFrames((prev) => ({ ...prev, [ev.attemptId]: ev.frame }));
        setStreamingAttempts((prev) => new Set(prev).add(ev.attemptId));
      },
      onStreamStart: (ev) => {
        setStreamingAttempts((prev) => new Set(prev).add(ev.attemptId));
        if (ev.attemptId === selectedIdRef.current) {
          webrtcViewerRef.current?.watch();
        }
      },
      onStreamStop: (ev) => {
        setStreamingAttempts((prev) => {
          const next = new Set(prev);
          next.delete(ev.attemptId);
          return next;
        });
        setLiveFrames((prev) => {
          const next = { ...prev };
          delete next[ev.attemptId];
          return next;
        });
      },
    });

    return () => {
      socket.off('proctor:event', onProctorEvent);
      socket.off('proctor:analyzed', onAnalyzed);
      socket.off('waiting:joined', onWaitingUpdate);
      socket.off('waiting:updated', onWaitingUpdate);
      socket.off('attempt:updated', onAttemptUpdated);
      unbindLive();
      webrtcViewerRef.current?.stop();
      socketRef.current = null;
    };
  }, [token, sessionId, refetchWaiting, refetch]);

  const liveSession = live as LiveSession | undefined;
  const attempts = liveSession?.attempts ?? [];
  const selected = attempts.find((a) => a.id === selectedId) ?? attempts[0];
  const waitingList = waiting as WaitingCandidate[];

  useEffect(() => {
    if (attempts.length && !selectedId) setSelectedId(attempts[0].id);
  }, [attempts, selectedId]);

  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);

  useEffect(() => {
    if (!socketRef.current || !selected || !sessionId) return;
    webrtcViewerRef.current?.stop();
    const viewer = new LiveWebRtcViewer(
      socketRef.current,
      selected.id,
      sessionId,
      (stream) => {
        if (webrtcVideoRef.current) {
          webrtcVideoRef.current.srcObject = stream;
          void webrtcVideoRef.current.play().catch(() => {});
        }
      },
    );
    webrtcViewerRef.current = viewer;
    viewer.watch();
    return () => viewer.stop();
  }, [selectedId, sessionId]);

  async function openSnapshot(alert: Alert) {
    setSnapshotAlert(alert);
    if (!token || !alert.id) return;
    setSnapshotLoading(true);
    setSnapshotUrl(null);
    setSnapshotAudioUrl(null);
    setSnapshotAiScore(alert.aiScore ?? null);
    try {
      const detail = await api.proctorEventDetail(token, alert.id);
      setSnapshotUrl(detail.evidenceUrl || null);
      setSnapshotAudioUrl(detail.audioEvidenceUrl || null);
      setSnapshotAiScore(detail.aiScore ?? null);
      if (detail.evidenceUrl || detail.audioEvidenceUrl) {
        setAlerts((prev) => prev.map((a) => (a.id === alert.id ? {
          ...a,
          evidenceUrl: detail.evidenceUrl ?? a.evidenceUrl,
          audioEvidenceUrl: detail.audioEvidenceUrl ?? a.audioEvidenceUrl,
          aiScore: detail.aiScore ?? a.aiScore,
        } : a)));
      }
    } catch {
      setSnapshotUrl(null);
      setSnapshotAudioUrl(null);
    } finally {
      setSnapshotLoading(false);
    }
  }

  function act(action: string) {
    if (!selected) return;
    interveneMut.mutate({ attemptId: selected.id, action });
  }

  function openAccommodations(c: WaitingCandidate) {
    setAccCandidate(c);
    setAccForm({
      extraTimeMinutes: c.extraTimeMinutes,
      extraTimePercent: c.extraTimePercent,
      breaksAllowed: c.breaksAllowed,
      cameraExempt: c.cameraExempt,
    });
  }

  const activeCount = attempts.filter((a) => a.status === 'IN_PROGRESS').length;
  const alertCount = alerts.length;
  const liveFeedCount = Object.keys(liveFrames).length;

  return (
    <DashboardShell>
      <PageHeader
        title="Live Invigilation"
        description="Monitor candidates in real time, manage the waiting room, and respond to AI integrity alerts."
        breadcrumbs={[{ label: 'Invigilation' }]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {sessionList.length > 0 && (
              <select
                className="h-9 rounded-lg border border-input bg-background px-3 text-sm font-medium shadow-sm focus:outline-none focus:ring-2 focus:ring-ring"
                value={sessionId ?? ''}
                onChange={(e) => { setSessionId(e.target.value); setSelectedId(null); }}
              >
                {sessionList.map((s) => (
                  <option key={s.id} value={s.id}>{s.title}</option>
                ))}
              </select>
            )}
            <Badge variant="live" className="h-9 px-3 flex items-center gap-1.5">
              <span className="status-dot status-dot-live" />
              {liveSession?.status === 'LIVE' ? 'LIVE' : liveSession?.status ?? '—'}
            </Badge>
          </div>
        }
      />

      {liveSession && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
          {[
            { label: 'Active exams', value: activeCount, sub: `${attempts.length} enrolled` },
            { label: 'Live feeds', value: liveFeedCount, sub: 'Webcam connected' },
            { label: 'Waiting room', value: waitingList.length, sub: 'Awaiting admit' },
            { label: 'AI alerts', value: alertCount, sub: 'Click to view snapshot' },
          ].map((stat) => (
            <div key={stat.label} className="rounded-xl border bg-card px-4 py-3 shadow-sm">
              <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{stat.label}</p>
              <p className="text-2xl font-semibold tabular-nums mt-0.5">{stat.value}</p>
              <p className="text-[11px] text-muted-foreground mt-0.5">{stat.sub}</p>
            </div>
          ))}
        </div>
      )}

      {liveSession ? (
        <div className="grid gap-6 xl:grid-cols-4">
          <div className="xl:col-span-3 space-y-6">
            {waitingList.length > 0 && (
              <Card className="shadow-sm border-primary/20 bg-primary/[0.02]">
                <CardHeader className="pb-3 flex flex-row items-center justify-between">
                  <CardTitle className="text-base flex items-center gap-2">
                    <Users className="h-4 w-4 text-primary" /> Waiting room
                    <Badge variant="secondary">{waitingList.length}</Badge>
                  </CardTitle>
                  <Button
                    size="sm"
                    onClick={() => admitMut.mutate({ admitAll: true })}
                    disabled={admitMut.isPending}
                  >
                    <UserCheck className="h-3 w-3 mr-1" /> Admit all
                  </Button>
                </CardHeader>
                <CardContent className="space-y-2">
                  {waitingList.map((c) => (
                    <div key={c.id} className="flex items-center justify-between gap-3 rounded-xl border bg-background/80 px-4 py-3 text-sm hover:border-primary/30 transition-colors">
                      <div className="min-w-0">
                        <p className="font-medium truncate">{c.candidate.name}</p>
                        <p className="text-xs text-muted-foreground truncate">{c.candidate.email}</p>
                        <div className="flex gap-1 mt-1">
                          {c.precheckPassed ? (
                            <Badge variant="secondary" className="text-[9px]">Precheck ✓</Badge>
                          ) : (
                            <Badge variant="outline" className="text-[9px]">No precheck</Badge>
                          )}
                          {(c.extraTimeMinutes > 0 || c.cameraExempt) && (
                            <Badge variant="outline" className="text-[9px]">Accommodations</Badge>
                          )}
                        </div>
                      </div>
                      <div className="flex gap-1 shrink-0">
                        <Button variant="ghost" size="sm" onClick={() => openAccommodations(c)}>
                          <Clock className="h-3 w-3" />
                        </Button>
                        <Button
                          size="sm"
                          onClick={() => admitMut.mutate({ candidateIds: [c.candidateId] })}
                          disabled={admitMut.isPending}
                        >
                          Admit
                        </Button>
                      </div>
                    </div>
                  ))}
                </CardContent>
              </Card>
            )}

            <Card className="overflow-hidden shadow-sm">
              <CardHeader className="pb-3 border-b bg-muted/30">
                <CardTitle className="text-base">{liveSession.title}</CardTitle>
                <p className="text-sm text-muted-foreground">
                  {activeCount} active · {attempts.length} total · select a tile for live view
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
                        whileTap={{ scale: 0.98 }}
                        className={`relative aspect-video rounded-xl border-2 overflow-hidden transition-all shadow-sm ${
                          selected?.id === a.id ? 'border-primary ring-2 ring-primary/25 shadow-md' : 'border-border hover:border-primary/40'
                        } ${a.events.length ? 'ring-1 ring-warning/50' : ''}`}
                      >
                        {liveFrames[a.id] ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={liveFrames[a.id]}
                            alt={`${a.candidate.name} live feed`}
                            className="absolute inset-0 h-full w-full object-cover bg-black"
                          />
                        ) : (
                          <div className="absolute inset-0 bg-gradient-to-br from-slate-900 to-slate-800 flex flex-col items-center justify-center gap-2">
                            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10">
                              <User className="h-5 w-5 text-white/60" />
                            </div>
                            <span className="text-[10px] text-white/50 font-medium">
                              {streamingAttempts.has(a.id) || a.status === 'IN_PROGRESS' ? 'Connecting…' : 'Offline'}
                            </span>
                          </div>
                        )}
                        {liveFrames[a.id] && (
                          <Badge className="absolute top-2 left-2 text-[9px] gap-1" variant="live">
                            <span className="status-dot status-dot-live h-1.5 w-1.5" /> LIVE
                          </Badge>
                        )}
                        <div className="absolute bottom-0 inset-x-0 glass px-2.5 py-2 flex items-center justify-between">
                          <span className="text-[11px] font-medium truncate text-white">{a.candidate.name}</span>
                          {a.events.length > 0 && <AlertTriangle className="h-3.5 w-3.5 text-warning shrink-0" />}
                        </div>
                        <Badge
                          className="absolute top-2 right-2 text-[9px] capitalize"
                          variant={a.status === 'IN_PROGRESS' ? 'success' : a.status === 'PAUSED' ? 'warning' : 'secondary'}
                        >
                          {a.status.replace('_', ' ').toLowerCase()}
                        </Badge>
                      </motion.button>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            {selected && (
              <Card className="shadow-sm overflow-hidden">
                <CardHeader className="pb-2 bg-muted/20 border-b">
                  <CardTitle className="text-sm flex items-center gap-2">
                    <Camera className="h-4 w-4 text-primary" /> {selected.candidate.name}
                  </CardTitle>
                  <div className="flex flex-wrap gap-2 mt-1">
                    <Badge variant="outline" className="text-[10px]">
                      Integrity {Math.round(selected.integrityScore)}%
                    </Badge>
                    {selected.proctorMessage && (
                      <Badge variant="warning" className="text-[10px]">{selected.proctorMessage}</Badge>
                    )}
                  </div>
                </CardHeader>
                <CardContent className="pt-4 space-y-3">
                  <div className="relative aspect-video rounded-xl bg-black overflow-hidden ring-1 ring-border">
                    <video
                      ref={webrtcVideoRef}
                      className="w-full h-full object-contain"
                      playsInline
                      autoPlay
                      muted
                    />
                    {!liveFrames[selected.id] && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-sm text-muted-foreground bg-muted/10">
                        <Loader2 className="h-6 w-6 animate-spin opacity-60" />
                        Establishing live connection…
                      </div>
                    )}
                  </div>
                  {liveFrames[selected.id] && (
                    <p className="text-[11px] text-muted-foreground text-center">HD WebRTC with JPEG grid fallback</p>
                  )}
                </CardContent>
              </Card>
            )}
          </div>

          <div className="space-y-4">
            <Card className="shadow-sm">
              <CardHeader className="pb-3 border-b bg-warning/5">
                <CardTitle className="text-sm flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-warning" /> AI Alerts
                  {alerts.length > 0 && <Badge variant="warning" className="ml-auto text-[10px]">{alerts.length}</Badge>}
                </CardTitle>
              </CardHeader>
              <CardContent className="max-h-72 overflow-y-auto space-y-2 pt-3">
                <AnimatePresence>
                  {alerts.length === 0 && (
                    <p className="text-sm text-muted-foreground py-4 text-center">No alerts yet</p>
                  )}
                  {alerts.map((a) => (
                    <motion.button
                      key={a.id}
                      type="button"
                      initial={{ opacity: 0, x: 8 }}
                      animate={{ opacity: 1, x: 0 }}
                      onClick={() => openSnapshot(a)}
                      className="w-full text-left rounded-xl border p-3 text-sm hover:bg-muted/60 hover:border-primary/30 transition-all"
                    >
                      <div className="flex items-center justify-between mb-1">
                        <Badge variant="warning">{a.type}</Badge>
                        <span className="text-[10px] text-muted-foreground">{a.time}</span>
                      </div>
                      <p className="text-muted-foreground text-xs">{a.reason}</p>
                      {(a.evidenceUrl || a.severity === 'HIGH' || a.severity === 'CRITICAL') && (
                        <p className="text-[10px] text-primary mt-1">Click to view snapshot</p>
                      )}
                    </motion.button>
                  ))}
                </AnimatePresence>
              </CardContent>
            </Card>

            <Card className="shadow-sm">
              <CardHeader className="pb-3 border-b"><CardTitle className="text-sm">Exam controls</CardTitle></CardHeader>
              <CardContent className="grid grid-cols-2 gap-2 pt-4">
                <Button variant="outline" size="sm" disabled={!selected || interveneMut.isPending} onClick={() => act('warn')}>
                  Warn
                </Button>
                <Button variant="outline" size="sm" disabled={!selected || interveneMut.isPending} onClick={() => act('pause')}>
                  <Pause className="h-3 w-3 mr-1" /> Pause
                </Button>
                <Button variant="outline" size="sm" disabled={!selected || interveneMut.isPending} onClick={() => act('resume')}>
                  <Play className="h-3 w-3 mr-1" /> Resume
                </Button>
                <Button variant="destructive" size="sm" disabled={!selected || interveneMut.isPending} onClick={() => act('disqualify')}>
                  Disqualify
                </Button>
                {actionFeedback && (
                  <p className="col-span-2 text-xs text-success bg-success/10 border border-success/20 rounded-lg px-3 py-2">
                    {actionFeedback}
                  </p>
                )}
                {interveneMut.isPending && (
                  <p className="col-span-2 text-xs text-muted-foreground flex items-center gap-1.5">
                    <Loader2 className="h-3 w-3 animate-spin" /> Sending action…
                  </p>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-3"><CardTitle className="text-sm">Broadcast</CardTitle></CardHeader>
              <CardContent>
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full border-destructive/40 text-destructive hover:bg-destructive/10"
                  disabled={!selected || interveneMut.isPending}
                  onClick={() => act('broadcast')}
                >
                  <MessageSquare className="h-4 w-4 mr-1.5" /> Send severe warning
                </Button>
                <p className="text-[10px] text-muted-foreground mt-2">
                  One severe broadcast per candidate. A second broadcast auto-submits their exam.
                </p>
              </CardContent>
            </Card>
          </div>
        </div>
      ) : (
        <Card><CardContent className="py-16 text-center text-muted-foreground">No sessions scheduled</CardContent></Card>
      )}

      {snapshotAlert && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4" onClick={() => setSnapshotAlert(null)}>
          <Card className="max-w-lg w-full shadow-elevated-lg animate-in zoom-in-95 duration-200" onClick={(e) => e.stopPropagation()}>
            <CardHeader className="flex flex-row items-start justify-between pb-2">
              <div>
                <CardTitle className="text-base">{snapshotAlert.type}</CardTitle>
                <p className="text-sm text-muted-foreground">{snapshotAlert.reason}</p>
                {snapshotAiScore != null && (
                  <p className="text-xs text-muted-foreground mt-1">
                    AI confidence: {Math.round(snapshotAiScore * 100)}%
                  </p>
                )}
              </div>
              <Button variant="ghost" size="sm" onClick={() => setSnapshotAlert(null)}>
                <X className="h-4 w-4" />
              </Button>
            </CardHeader>
            <CardContent className="space-y-4">
              {snapshotLoading && <p className="text-sm text-muted-foreground py-8 text-center">Loading evidence…</p>}
              {!snapshotLoading && snapshotUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={snapshotUrl}
                  alt="Proctor evidence snapshot"
                  className="w-full max-h-[60vh] object-contain rounded-lg border bg-black/80"
                />
              )}
              {!snapshotLoading && snapshotAudioUrl && (
                <div className="rounded-lg border bg-muted/40 p-3">
                  <p className="text-xs font-medium text-muted-foreground mb-2">Audio recording at time of alert</p>
                  <audio controls src={snapshotAudioUrl} className="w-full" preload="metadata">
                    Your browser does not support audio playback.
                  </audio>
                </div>
              )}
              {!snapshotLoading && !snapshotUrl && !snapshotAudioUrl && (
                <p className="text-sm text-muted-foreground py-8 text-center">No evidence captured for this alert yet</p>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {accCandidate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4" onClick={() => setAccCandidate(null)}>
          <Card className="max-w-md w-full shadow-elevated-lg animate-in zoom-in-95 duration-200" onClick={(e) => e.stopPropagation()}>
            <CardHeader>
              <CardTitle className="text-base">Accommodations — {accCandidate.candidate.name}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="extraMins">Extra time (mins)</Label>
                  <Input
                    id="extraMins"
                    type="number"
                    min={0}
                    value={accForm.extraTimeMinutes}
                    onChange={(e) => setAccForm((f) => ({ ...f, extraTimeMinutes: Number(e.target.value) }))}
                  />
                </div>
                <div>
                  <Label htmlFor="extraPct">Extra time (%)</Label>
                  <Input
                    id="extraPct"
                    type="number"
                    min={0}
                    max={100}
                    value={accForm.extraTimePercent}
                    onChange={(e) => setAccForm((f) => ({ ...f, extraTimePercent: Number(e.target.value) }))}
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={accForm.breaksAllowed}
                  onChange={(e) => setAccForm((f) => ({ ...f, breaksAllowed: e.target.checked }))}
                />
                Breaks allowed
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={accForm.cameraExempt}
                  onChange={(e) => setAccForm((f) => ({ ...f, cameraExempt: e.target.checked }))}
                />
                Camera exempt (low proctoring)
              </label>
              <div className="flex gap-2">
                <Button className="flex-1" onClick={() => accommodationsMut.mutate()} disabled={accommodationsMut.isPending}>
                  Save
                </Button>
                <Button variant="outline" onClick={() => setAccCandidate(null)}>Cancel</Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </DashboardShell>
  );
}
