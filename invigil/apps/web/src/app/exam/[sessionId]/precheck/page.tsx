'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Camera, Mic, Monitor, Wifi, CheckCircle2, XCircle, Loader2, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { ExamFlowShell } from '@/components/exam/exam-flow-shell';
import { cn } from '@/lib/utils';

type Check = { id: string; label: string; ok: boolean | null; detail?: string; icon: typeof Camera };

const CHECK_DEFS: Check[] = [
  { id: 'browser', label: 'Supported browser', ok: null, icon: Monitor },
  { id: 'camera', label: 'Webcam access', ok: null, icon: Camera },
  { id: 'mic', label: 'Microphone access', ok: null, icon: Mic },
  { id: 'fullscreen', label: 'Fullscreen support', ok: null, icon: Monitor },
  { id: 'bandwidth', label: 'Network connectivity', ok: null, icon: Wifi },
];

export default function PrecheckPage() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const { token, user } = useAuth();
  const router = useRouter();
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [running, setRunning] = useState(false);
  const [checks, setChecks] = useState<Check[]>(CHECK_DEFS);
  const [done, setDone] = useState(false);
  const [passed, setPassed] = useState(false);

  useEffect(() => {
    if (!user) router.replace('/login');
  }, [user, router]);

  useEffect(() => {
    if (!token || !sessionId) return;
    api.precheckStatus(token, sessionId).then((s) => {
      if (s.passed) router.replace(`/exam/${sessionId}/waiting`);
    }).catch(() => {});
  }, [token, sessionId, router]);

  const passedCount = checks.filter((c) => c.ok === true).length;
  const progress = done ? 100 : checks.some((c) => c.ok !== null) ? (passedCount / checks.length) * 100 : 0;

  const runChecks = useCallback(async () => {
    if (!token || !sessionId) return;
    setRunning(true);
    setDone(false);
    const next = CHECK_DEFS.map((c) => ({ ...c, ok: null as boolean | null }));

    const browserOk = typeof window !== 'undefined' && /Chrome|Edg\//.test(navigator.userAgent);
    next[0] = { ...next[0], ok: browserOk, detail: browserOk ? 'Chrome / Edge' : 'Use Chrome or Edge' };

    let cameraOk = false;
    let micOk = false;
    try {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      cameraOk = stream.getVideoTracks().length > 0;
      micOk = stream.getAudioTracks().length > 0;
    } catch {
      cameraOk = false;
      micOk = false;
    }
    next[1] = { ...next[1], ok: cameraOk };
    next[2] = { ...next[2], ok: micOk };

    const fsOk = typeof document.documentElement.requestFullscreen === 'function';
    next[3] = { ...next[3], ok: fsOk };

    let bandwidthMbps: number | undefined;
    let netOk = navigator.onLine;
    try {
      const start = performance.now();
      await fetch(`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000'}/v1/health/live`, { cache: 'no-store' });
      const ms = performance.now() - start;
      bandwidthMbps = ms < 500 ? 10 : ms < 1500 ? 5 : 1;
      netOk = ms < 3000;
    } catch {
      netOk = false;
    }
    next[4] = { ...next[4], ok: netOk, detail: netOk ? `~${bandwidthMbps} Mbps est.` : 'Unreachable' };

    setChecks(next);
    const allPass = next.every((c) => c.ok);
    setPassed(allPass);
    setDone(true);

    await api.submitPrecheck(token, sessionId, {
      camera: cameraOk,
      microphone: micOk,
      browser: navigator.userAgent,
      fullscreen: fsOk,
      bandwidthMbps,
      screenWidth: window.screen.width,
      screenHeight: window.screen.height,
    });
    setRunning(false);
  }, [token, sessionId]);

  useEffect(() => () => streamRef.current?.getTracks().forEach((t) => t.stop()), []);

  return (
    <ExamFlowShell
      title="System pre-check"
      description="Verify your camera, microphone, and connection before entering the waiting room."
      steps={[
        { label: 'Pre-check', active: true },
        { label: 'Waiting room' },
        { label: 'Exam' },
      ]}
    >
      <div className="p-6 space-y-5">
        <div className="relative aspect-video rounded-xl bg-black overflow-hidden ring-1 ring-border/80">
          <video ref={videoRef} className="w-full h-full object-cover mirror" playsInline muted autoPlay />
          {!streamRef.current && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-muted-foreground bg-muted/20">
              <Camera className="h-8 w-8 opacity-40" />
              <span className="text-xs">Camera preview appears after check</span>
            </div>
          )}
          <div className="absolute top-3 left-3">
            <Badge variant="secondary" className="text-[10px] gap-1 bg-black/50 text-white border-0">
              <ShieldCheck className="h-3 w-3" /> Proctored session
            </Badge>
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Device checks</span>
            <span>{done ? `${passedCount}/${checks.length} passed` : running ? 'Running…' : 'Not started'}</span>
          </div>
          <Progress value={progress} className="h-1.5" />
        </div>

        <ul className="space-y-2">
          {checks.map((c) => {
            const Icon = c.icon;
            return (
              <li
                key={c.id}
                className={cn(
                  'flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-sm transition-colors',
                  c.ok === true && 'border-success/30 bg-success/5',
                  c.ok === false && 'border-destructive/30 bg-destructive/5',
                )}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <span className={cn(
                    'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                    c.ok === true ? 'bg-success/10 text-success' : c.ok === false ? 'bg-destructive/10 text-destructive' : 'bg-muted text-muted-foreground',
                  )}>
                    <Icon className="h-4 w-4" />
                  </span>
                  <span>
                    <span className="font-medium block">{c.label}</span>
                    {c.detail && <span className="text-[11px] text-muted-foreground">{c.detail}</span>}
                  </span>
                </span>
                {c.ok === null ? (
                  <Badge variant="secondary" className="shrink-0">Pending</Badge>
                ) : c.ok ? (
                  <CheckCircle2 className="h-5 w-5 text-success shrink-0" />
                ) : (
                  <XCircle className="h-5 w-5 text-destructive shrink-0" />
                )}
              </li>
            );
          })}
        </ul>

        {!done ? (
          <Button className="w-full h-11 rounded-xl" onClick={runChecks} disabled={running}>
            {running ? (
              <><Loader2 className="h-4 w-4 animate-spin mr-2" /> Running checks…</>
            ) : (
              'Run system check'
            )}
          </Button>
        ) : (
          <div className="space-y-2">
            <Button
              className="w-full h-11 rounded-xl"
              disabled={!passed}
              onClick={() => router.push(`/exam/${sessionId}/waiting`)}
            >
              {passed ? 'Continue to waiting room' : 'Fix issues and run again'}
            </Button>
            {!passed && (
              <Button variant="outline" className="w-full rounded-xl" onClick={runChecks}>
                Re-run checks
              </Button>
            )}
          </div>
        )}
      </div>
    </ExamFlowShell>
  );
}
