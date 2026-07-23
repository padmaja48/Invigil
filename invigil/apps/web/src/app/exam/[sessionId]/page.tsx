'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ChevronLeft,
  ChevronRight,
  Flag,
  Wifi,
  WifiOff,
  Video,
  Mic,
  Cloud,
  CloudOff,
  Maximize,
  Circle,
  CheckCircle2,
  IdCard,
  RefreshCw,
  ScanLine,
  Upload,
  AlertTriangle,
} from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { api, ExamStart, IdentityStatus } from '@/lib/api';
import { ProctorEngine } from '@/lib/proctor';
import { LiveMonitorPublisher } from '@/lib/live-monitor';
import { LiveWebRtcPublisher } from '@/lib/webrtc-live';
import { getSocket, joinAttempt, joinSession } from '@/lib/socket';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { ExamControlOverlay, ExamControlNotice } from '@/components/exam/exam-control-overlay';
import { releaseExamMedia } from '@/lib/media';
import { cn } from '@/lib/utils';

type EnvAngle = 'front' | 'left' | 'right' | 'desk';

const ENV_ANGLES: { key: EnvAngle; label: string }[] = [
  { key: 'front', label: 'Front' },
  { key: 'left', label: 'Left' },
  { key: 'right', label: 'Right' },
  { key: 'desk', label: 'Desk' },
];

function identityReady(status?: IdentityStatus | null) {
  return ['PENDING', 'APPROVED'].includes(status?.identity?.status || '');
}

export default function ExamPage() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const { token, user } = useAuth();
  const router = useRouter();
  const videoRef = useRef<HTMLVideoElement>(null);
  const precheckVideoRef = useRef<HTMLVideoElement>(null);
  const proctorRef = useRef<ProctorEngine | null>(null);
  const livePublisherRef = useRef<LiveMonitorPublisher | null>(null);
  const webrtcPublisherRef = useRef<LiveWebRtcPublisher | null>(null);
  const resumeStartedRef = useRef(false);
  const precheckStreamRef = useRef<MediaStream | null>(null);
  const mediaReleasedRef = useRef(false);
  const proctorActionHandlerRef = useRef<((ev: {
    action: string;
    message?: string;
    reason?: string;
    warningsUsed?: number;
    warningsRemaining?: number;
    autoSubmitted?: boolean;
  }) => void) | null>(null);

  const [exam, setExam] = useState<ExamStart | null>(null);
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [current, setCurrent] = useState(0);
  const [flagged, setFlagged] = useState<Set<string>>(new Set());
  const [nudge, setNudge] = useState('');
  const [timeLeft, setTimeLeft] = useState('');
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [online, setOnline] = useState(true);
  const [saved, setSaved] = useState(true);
  const [runResult, setRunResult] = useState<string | null>(null);
  const [precheckStatus, setPrecheckStatus] = useState<IdentityStatus | null>(null);
  const [precheckStream, setPrecheckStream] = useState<MediaStream | null>(null);
  const [selfieImage, setSelfieImage] = useState<string | null>(null);
  const [idDocumentImage, setIdDocumentImage] = useState<string | null>(null);
  const [environmentImages, setEnvironmentImages] = useState<Partial<Record<EnvAngle, string>>>({});
  const [envIndex, setEnvIndex] = useState(0);
  const [precheckError, setPrecheckError] = useState<string | null>(null);
  const [precheckBusy, setPrecheckBusy] = useState(false);
  const [attemptStatus, setAttemptStatus] = useState<string>('IN_PROGRESS');
  const [controlNotice, setControlNotice] = useState<ExamControlNotice | null>(null);
  const autoSubmittingRef = useRef(false);
  const examPaused = attemptStatus === 'PAUSED';
  const examDisqualified = attemptStatus === 'DISQUALIFIED';
  const examLocked = examPaused || examDisqualified;

  const releaseAllMedia = useCallback(() => {
    if (mediaReleasedRef.current && !proctorRef.current) return;
    mediaReleasedRef.current = true;
    livePublisherRef.current?.stop();
    livePublisherRef.current = null;
    webrtcPublisherRef.current?.stop();
    webrtcPublisherRef.current = null;
    proctorRef.current?.stop();
    proctorRef.current = null;
    releaseExamMedia({
      videoEl: videoRef.current,
      precheckVideoEl: precheckVideoRef.current,
      precheckStream: precheckStreamRef.current,
    });
    precheckStreamRef.current = null;
    setPrecheckStream(null);
  }, []);

  const showAutoSubmitNotice = useCallback((reason: string) => {
    if (autoSubmittingRef.current) return;
    autoSubmittingRef.current = true;
    setControlNotice({ kind: 'auto_submit', reason });
    releaseAllMedia();
    window.setTimeout(() => router.push('/dashboard/candidate/results'), 2500);
  }, [router, releaseAllMedia]);

  const handleProctorAction = useCallback((ev: {
    action: string;
    message?: string;
    reason?: string;
    warningsUsed?: number;
    warningsRemaining?: number;
    autoSubmitted?: boolean;
  }) => {
    const action = ev.action?.toLowerCase();
    setNudge(ev.message || `Invigilator: ${action}`);

    if (action === 'warn') {
      const used = ev.warningsUsed ?? 1;
      const remaining = ev.warningsRemaining ?? Math.max(0, 3 - used);
      setControlNotice({ kind: 'warn', warningsUsed: used, warningsRemaining: remaining });
      return;
    }
    if (action === 'broadcast') {
      setControlNotice({ kind: 'broadcast' });
      return;
    }
    if (action === 'pause') {
      setAttemptStatus('PAUSED');
      setControlNotice({ kind: 'pause' });
      return;
    }
    if (action === 'resume') {
      setAttemptStatus('IN_PROGRESS');
      setControlNotice({ kind: 'resume' });
      return;
    }
    if (action === 'disqualify') {
      setAttemptStatus('DISQUALIFIED');
      setControlNotice({ kind: 'disqualify' });
      releaseAllMedia();
      return;
    }
    if (action === 'terminate') {
      setAttemptStatus('TERMINATED');
      releaseAllMedia();
      window.setTimeout(() => router.push('/dashboard/candidate/results'), 2000);
      return;
    }
    if (action === 'auto_submit') {
      showAutoSubmitNotice(ev.reason || ev.message || 'Your exam was automatically submitted by the invigilator.');
    }
  }, [showAutoSubmitNotice, releaseAllMedia, router]);

  proctorActionHandlerRef.current = handleProctorAction;

  const startExam = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      await document.documentElement.requestFullscreen().catch(() => {});
      precheckStreamRef.current?.getTracks().forEach((track) => track.stop());
      precheckStreamRef.current = null;
      setPrecheckStream(null);
      const data = await api.startAttempt(token, sessionId);
      mediaReleasedRef.current = false;
      setExam(data);
      setAnswers(data.savedAnswers || {});
      setAttemptStatus(data.status || 'IN_PROGRESS');
      if (data.status === 'PAUSED') {
        setControlNotice({ kind: 'pause' });
      }
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Failed to start');
      router.push('/dashboard/candidate');
    } finally {
      setLoading(false);
    }
  }, [token, sessionId, router]);

  /** After exam UI mounts (video element exists), start proctor + live publishers. */
  useEffect(() => {
    if (!exam || !token || !sessionId) return;
    let cancelled = false;

    (async () => {
      // Wait for React to paint the exam <video> after setExam
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      });
      if (cancelled) return;

      let video = videoRef.current;
      for (let i = 0; i < 20 && !video; i++) {
        await new Promise((r) => setTimeout(r, 50));
        video = videoRef.current;
      }
      if (cancelled) return;

      // Tear down any prior engine before starting fresh
      livePublisherRef.current?.stop();
      webrtcPublisherRef.current?.stop();
      proctorRef.current?.stop();
      livePublisherRef.current = null;
      webrtcPublisherRef.current = null;
      proctorRef.current = null;

      const engine = new ProctorEngine(exam.attemptId, token, {
        level: exam.proctoringLevel,
        onNudge: (_, msg) => setNudge(msg),
        onFlag: () => {},
      });
      if (cancelled) {
        engine.stop();
        return;
      }
      proctorRef.current = engine;
      mediaReleasedRef.current = false;
      await engine.start(video || undefined);
      if (cancelled) {
        engine.stop();
        proctorRef.current = null;
        return;
      }
      if (videoRef.current) {
        await engine.attachVideo(videoRef.current);
      }

      const socket = getSocket(token);
      joinSession(token, sessionId);
      joinAttempt(token, exam.attemptId);

      const onAction = (ev: Parameters<NonNullable<typeof proctorActionHandlerRef.current>>[0]) => {
        proctorActionHandlerRef.current?.(ev);
      };
      const onAttemptUpdated = (ev: { attemptId: string; status: string }) => {
        if (ev.attemptId !== exam.attemptId) return;
        if (['SUBMITTED', 'DISQUALIFIED', 'TERMINATED'].includes(ev.status)) {
          setAttemptStatus(ev.status);
          releaseAllMedia();
        }
      };
      socket.off('proctor:action');
      socket.off('attempt:updated');
      socket.on('proctor:action', onAction);
      socket.on('attempt:updated', onAttemptUpdated);

      if (exam.proctoringLevel !== 'low') {
        livePublisherRef.current = new LiveMonitorPublisher(
          socket,
          sessionId,
          exam.attemptId,
          user?.name || user?.email || 'Candidate',
          () => videoRef.current,
        );
        livePublisherRef.current.start();
        webrtcPublisherRef.current = new LiveWebRtcPublisher(
          socket,
          sessionId,
          exam.attemptId,
          () => engine.getStream() || (videoRef.current?.srcObject as MediaStream | null) || null,
        );
        webrtcPublisherRef.current.start();
      }
    })().catch((e) => {
      console.error('Proctor bootstrap failed', e);
    });

    return () => {
      cancelled = true;
      if (token) {
        const socket = getSocket(token);
        socket.off('proctor:action');
        socket.off('attempt:updated');
      }
      livePublisherRef.current?.stop();
      webrtcPublisherRef.current?.stop();
      proctorRef.current?.stop();
      livePublisherRef.current = null;
      webrtcPublisherRef.current = null;
      proctorRef.current = null;
    };
  }, [exam?.attemptId, exam?.proctoringLevel, token, sessionId, user?.name, user?.email, releaseAllMedia, exam]);

  useEffect(() => {
    if (!user) router.replace('/login');
  }, [user, router]);

  useEffect(() => {
    if (!token || !sessionId) return;
    api.mySessions(token).then((sessions) => {
      const row = (sessions as { session: { id: string }; attempt: { status: string } | null }[]).find(
        (s) => s.session.id === sessionId,
      );
      if (row?.attempt?.status === 'SUBMITTED') router.replace('/dashboard/candidate/results');
    }).catch(() => {});
  }, [token, sessionId, router]);

  useEffect(() => {
    if (!token || !sessionId || exam) return;
    api.precheckStatus(token, sessionId)
      .then((s) => {
        if (s.requirePrecheck && !s.passed) {
          router.replace(`/exam/${sessionId}/precheck`);
        } else if (s.waitingRoomEnabled && !s.admittedAt) {
          router.replace(`/exam/${sessionId}/waiting`);
        }
      })
      .catch(() => {});
  }, [token, sessionId, exam, router]);

  useEffect(() => {
    if (!token || !sessionId || exam) return;
    api.identityStatus(token, sessionId)
      .then(setPrecheckStatus)
      .catch(() => {});
  }, [token, sessionId, exam]);

  useEffect(() => {
    if (exam || !token) return;
    const needsPrecheck = !!precheckStatus?.requirements?.requireIdentity || !!precheckStatus?.requirements?.requireEnvironmentScan;
    if (!needsPrecheck) return;
    let mounted = true;
    navigator.mediaDevices?.getUserMedia({ video: true, audio: false })
      .then((stream) => {
        if (!mounted) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        setPrecheckStream(stream);
        precheckStreamRef.current = stream;
        if (precheckVideoRef.current) {
          precheckVideoRef.current.srcObject = stream;
          void precheckVideoRef.current.play();
        }
      })
      .catch(() => setPrecheckError('Camera access is required for precheck.'));
    return () => {
      mounted = false;
    };
  }, [exam, token, precheckStatus?.requirements?.requireEnvironmentScan, precheckStatus?.requirements?.requireIdentity]);

  useEffect(() => {
    if (!precheckVideoRef.current || !precheckStream) return;
    precheckVideoRef.current.srcObject = precheckStream;
    void precheckVideoRef.current.play();
  }, [precheckStream]);

  useEffect(() => {
    if (!token || !sessionId || exam || loading || resumeStartedRef.current || !precheckStatus) return;
    api.mySessions(token).then((sessions) => {
      const row = (sessions as { session: { id: string }; attempt: { status: string } | null }[]).find(
        (s) => s.session.id === sessionId,
      );
      const status = row?.attempt?.status;
      if (status !== 'IN_PROGRESS' && status !== 'PAUSED') return;

      const requireIdentity = precheckStatus.requirements?.requireIdentity ?? false;
      const requireEnvironmentScan = precheckStatus.requirements?.requireEnvironmentScan ?? false;
      const identityOk = !requireIdentity || identityReady(precheckStatus);
      const envOk = !requireEnvironmentScan || !!precheckStatus.environmentScan;
      if (!identityOk || !envOk) return;

      resumeStartedRef.current = true;
      void startExam();
    }).catch(() => {});
  }, [token, sessionId, exam, loading, precheckStatus, startExam]);

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  useEffect(() => {
    if (!exam?.endsAt || !token || examLocked) return;
    const tick = () => {
      const ms = new Date(exam.endsAt).getTime() - Date.now();
      if (ms <= 0) {
        setTimeLeft('00:00');
        if (!autoSubmittingRef.current) {
          autoSubmittingRef.current = true;
          void (async () => {
            try {
              await api.saveAnswers(token, exam.attemptId, answers);
              await api.submit(token, exam.attemptId);
            } catch {
              /* best-effort submit on timeout */
            } finally {
              releaseAllMedia();
              router.push('/dashboard/candidate/results');
            }
          })();
        }
        return;
      }
      const m = Math.floor(ms / 60000);
      const s = Math.floor((ms % 60000) / 1000);
      setTimeLeft(`${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [exam?.endsAt, exam?.attemptId, exam, token, examLocked, answers, releaseAllMedia, router]);

  useEffect(() => {
    if (!exam || !token || examLocked) return;
    const id = setInterval(() => {
      setSaved(false);
      api.saveAnswers(token, exam.attemptId, answers)
        .then(() => setSaved(true))
        .catch(() => {});
    }, 15000);
    return () => clearInterval(id);
  }, [exam, token, answers, examLocked]);

  useEffect(() => () => {
    releaseAllMedia();
  }, [releaseAllMedia]);

  async function handleSubmit() {
    if (!exam || !token || examLocked) return;
    setSubmitting(true);
    try {
      await api.saveAnswers(token, exam.attemptId, answers);
      await api.submit(token, exam.attemptId);
      router.push('/dashboard/candidate/results');
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Submit failed');
    } finally {
      releaseAllMedia();
      setSubmitting(false);
    }
  }

  function captureFrame() {
    const video = precheckVideoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      setPrecheckError('Camera preview is not ready yet.');
      return null;
    }
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    setPrecheckError(null);
    return canvas.toDataURL('image/jpeg', 0.88);
  }

  function captureSelfie() {
    const image = captureFrame();
    if (image) setSelfieImage(image);
  }

  function captureIdFromCamera() {
    const image = captureFrame();
    if (image) setIdDocumentImage(image);
  }

  function captureEnvironment() {
    const image = captureFrame();
    if (!image) return;
    const angle = ENV_ANGLES[envIndex];
    setEnvironmentImages((prev) => ({ ...prev, [angle.key]: image }));
    setEnvIndex((idx) => Math.min(idx + 1, ENV_ANGLES.length - 1));
  }

  function handleIdUpload(file?: File) {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setPrecheckError('Upload an image file for the ID document.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setIdDocumentImage(String(reader.result || ''));
    reader.onerror = () => setPrecheckError('Could not read the ID document image.');
    reader.readAsDataURL(file);
  }

  async function submitPrecheckAndStart() {
    if (!token) return;
    const requireIdentity = precheckStatus?.requirements?.requireIdentity ?? false;
    const requireEnvironmentScan = precheckStatus?.requirements?.requireEnvironmentScan ?? false;
    const hasIdentity = !requireIdentity || identityReady(precheckStatus);
    const hasEnvironment = !requireEnvironmentScan || !!precheckStatus?.environmentScan;
    const allEnvironmentCaptured = !requireEnvironmentScan || ENV_ANGLES.every((angle) => environmentImages[angle.key]);

    if (!requireIdentity && !requireEnvironmentScan) {
      await startExam();
      return;
    }

    if (requireIdentity && !hasIdentity && (!selfieImage || !idDocumentImage)) {
      setPrecheckError('Selfie and ID document are required.');
      return;
    }
    if (requireEnvironmentScan && !hasEnvironment && !allEnvironmentCaptured) {
      setPrecheckError('All environment angles are required.');
      return;
    }

    setPrecheckBusy(true);
    setPrecheckError(null);
    try {
      if (requireIdentity && !hasIdentity) {
        await api.verifyIdentity(token, { sessionId, selfieImage: selfieImage!, idDocumentImage: idDocumentImage! });
      }
      if (requireEnvironmentScan && !hasEnvironment) {
        await api.submitEnvironmentScan(token, {
          sessionId,
          front: environmentImages.front!,
          left: environmentImages.left!,
          right: environmentImages.right!,
          desk: environmentImages.desk!,
        });
      }
      const status = await api.identityStatus(token, sessionId);
      setPrecheckStatus(status);
      await startExam();
    } catch (e) {
      setPrecheckError(e instanceof Error ? e.message : 'Precheck failed');
    } finally {
      setPrecheckBusy(false);
      setLoading(false);
    }
  }

  function toggleFlag(id: string) {
    setFlagged((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  if (!exam) {
    const requireIdentity = precheckStatus?.requirements?.requireIdentity ?? false;
    const requireEnvironmentScan = precheckStatus?.requirements?.requireEnvironmentScan ?? false;
    const hasIdentity = !requireIdentity || identityReady(precheckStatus);
    const hasEnvironment = !requireEnvironmentScan || !!precheckStatus?.environmentScan;
    const currentAngle = ENV_ANGLES[envIndex];
    const allEnvironmentCaptured = !requireEnvironmentScan || ENV_ANGLES.every((angle) => environmentImages[angle.key]);

    return (
      <div className="min-h-screen bg-background p-4 md:p-8">
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="mx-auto grid max-w-6xl gap-6 lg:grid-cols-[minmax(0,1.2fr)_360px]">
          <div className="space-y-4">
            <div>
              <h1 className="text-2xl font-bold">System check</h1>
              <p className="text-sm text-muted-foreground">
                {requireIdentity || requireEnvironmentScan ? 'Complete required checks before the exam opens.' : 'This assessment is ready to start.'}
              </p>
            </div>

            <div className="relative overflow-hidden rounded-xl border bg-muted aspect-video">
              <video ref={precheckVideoRef} className="h-full w-full object-cover" muted playsInline />
              {!precheckStream && (
                <div className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">
                  Camera preview
                </div>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl border bg-card p-4">
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-sm font-semibold">Selfie</span>
                  {hasIdentity || selfieImage ? <CheckCircle2 className="h-4 w-4 text-success" /> : <Video className="h-4 w-4 text-muted-foreground" />}
                </div>
                <Button variant="outline" size="sm" className="w-full" onClick={captureSelfie} disabled={!requireIdentity || hasIdentity || !precheckStream}>
                  <Video className="mr-1.5 h-4 w-4" /> Capture
                </Button>
              </div>

              <div className="rounded-xl border bg-card p-4">
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-sm font-semibold">ID document</span>
                  {hasIdentity || idDocumentImage ? <CheckCircle2 className="h-4 w-4 text-success" /> : <IdCard className="h-4 w-4 text-muted-foreground" />}
                </div>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" className="flex-1" onClick={captureIdFromCamera} disabled={!requireIdentity || hasIdentity || !precheckStream}>
                    <IdCard className="mr-1.5 h-4 w-4" /> Capture
                  </Button>
                  <label className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-md border bg-background hover:bg-muted">
                    <Upload className="h-4 w-4" />
                    <input type="file" accept="image/*" className="sr-only" disabled={!requireIdentity || hasIdentity} onChange={(e) => handleIdUpload(e.target.files?.[0])} />
                  </label>
                </div>
              </div>

              <div className="rounded-xl border bg-card p-4">
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-sm font-semibold">{hasEnvironment ? 'Environment' : currentAngle.label}</span>
                  {hasEnvironment || allEnvironmentCaptured ? <CheckCircle2 className="h-4 w-4 text-success" /> : <ScanLine className="h-4 w-4 text-muted-foreground" />}
                </div>
                <Button variant="outline" size="sm" className="w-full" onClick={captureEnvironment} disabled={!requireEnvironmentScan || hasEnvironment || !precheckStream}>
                  <ScanLine className="mr-1.5 h-4 w-4" /> Capture
                </Button>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {ENV_ANGLES.map((angle, index) => (
                <Button
                  key={angle.key}
                  type="button"
                  variant={envIndex === index ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => setEnvIndex(index)}
                  disabled={!requireEnvironmentScan || hasEnvironment}
                >
                  {environmentImages[angle.key] || hasEnvironment ? <CheckCircle2 className="mr-1.5 h-4 w-4" /> : null}
                  {angle.label}
                </Button>
              ))}
            </div>
          </div>

          <div className="space-y-4">
            <div className="rounded-xl border bg-card p-5 shadow-soft">
              <h2 className="mb-4 text-sm font-semibold">Precheck status</h2>
              <div className="space-y-3 text-sm">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-muted-foreground">Identity</span>
                  <Badge variant={hasIdentity ? 'success' : selfieImage && idDocumentImage ? 'warning' : 'secondary'}>
                    {!requireIdentity ? 'NOT REQUIRED' : hasIdentity ? precheckStatus?.identity?.status : selfieImage && idDocumentImage ? 'READY' : 'NEEDED'}
                  </Badge>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-muted-foreground">Environment</span>
                  <Badge variant={hasEnvironment || allEnvironmentCaptured ? 'success' : 'secondary'}>
                    {!requireEnvironmentScan ? 'NOT REQUIRED' : hasEnvironment ? 'COMPLETED' : allEnvironmentCaptured ? 'READY' : `${Object.keys(environmentImages).length}/4`}
                  </Badge>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-muted-foreground">Camera</span>
                  <Badge variant={!requireIdentity && !requireEnvironmentScan ? 'secondary' : precheckStream ? 'success' : 'secondary'}>
                    {!requireIdentity && !requireEnvironmentScan ? 'NOT REQUIRED' : precheckStream ? 'ON' : 'WAITING'}
                  </Badge>
                </div>
              </div>

              {precheckError && (
                <p className="mt-4 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{precheckError}</p>
              )}

              <Button
                size="lg"
                className="mt-5 h-12 w-full rounded-xl"
                onClick={submitPrecheckAndStart}
                disabled={!token || precheckBusy || loading}
              >
                {precheckBusy || loading ? (
                  <><RefreshCw className="mr-2 h-4 w-4 animate-spin" /> Starting</>
                ) : (
                  'Start exam'
                )}
              </Button>
            </div>

            <div className="rounded-xl border bg-background-secondary p-4">
              <div className="flex justify-center gap-6 text-sm text-muted-foreground">
                <span className="flex items-center gap-1.5"><Video className={cn('h-4 w-4', precheckStream && 'text-success')} /> Camera</span>
                <span className="flex items-center gap-1.5"><Mic className="h-4 w-4 text-success" /> Microphone</span>
                <span className="flex items-center gap-1.5"><Maximize className="h-4 w-4 text-success" /> Fullscreen</span>
              </div>
            </div>
          </div>
        </motion.div>
      </div>
    );
  }
  const q = exam.questions[current];
  const progress = ((current + 1) / exam.questions.length) * 100;
  const objectiveOptions =
    q.type === 'TRUE_FALSE'
      ? ['True', 'False']
      : Array.isArray(q.options)
        ? (q.options as string[])
        : [];

  return (
    <div className="min-h-screen bg-background flex flex-col relative">
      <ExamControlOverlay
        notice={controlNotice}
        paused={examPaused}
        disqualified={examDisqualified}
        onDismissNotice={() => setControlNotice(null)}
        onPauseInteraction={() => {
          if (examPaused && !controlNotice) setControlNotice({ kind: 'pause' });
        }}
      />
      {nudge && (
        <div className="bg-warning/10 border-b border-warning/30 px-4 py-2 text-center text-xs font-medium text-warning md:hidden">
          {nudge}
        </div>
      )}
      <header className="border-b bg-card/90 backdrop-blur-xl px-4 md:px-6 py-3 flex items-center justify-between gap-4 sticky top-0 z-50 shadow-sm">
        <div className="min-w-0">
          <h1 className="font-semibold text-sm md:text-base truncate">{exam.examTitle}</h1>
          <Progress value={progress} className="h-1.5 mt-2 w-32 md:w-48" />
        </div>

        <div className="flex items-center gap-2 md:gap-3">
          <AnimatePresence>
            {nudge && (
              <motion.div
                initial={{ opacity: 0, x: 10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0 }}
                className="hidden md:flex items-center gap-1.5 rounded-full border border-warning/40 bg-warning/10 px-3 py-1 text-xs text-warning font-medium max-w-[200px] truncate"
              >
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                {nudge}
              </motion.div>
            )}
          </AnimatePresence>

          <div className="flex items-center gap-1.5 text-xs text-muted-foreground rounded-lg bg-muted/50 px-2 py-1">
            {saved ? <Cloud className="h-3.5 w-3.5 text-success" /> : <CloudOff className="h-3.5 w-3.5 animate-pulse text-warning" />}
            <span className="hidden sm:inline">{saved ? 'Saved' : 'Saving…'}</span>
          </div>

          <div className="flex items-center gap-1.5 text-xs rounded-lg bg-muted/50 px-2 py-1">
            {online ? <Wifi className="h-3.5 w-3.5 text-success" /> : <WifiOff className="h-3.5 w-3.5 text-destructive" />}
          </div>

          <div className={cn(
            'font-mono text-lg md:text-xl font-bold tabular-nums px-3 py-1.5 rounded-lg ring-1',
            timeLeft === '00:00' ? 'bg-destructive/10 text-destructive ring-destructive/30' : 'bg-primary/5 text-foreground ring-primary/20',
          )}>
            {timeLeft}
          </div>

          <div className="relative rounded-lg ring-2 ring-success/30 overflow-hidden shrink-0">
            <video ref={videoRef} className="w-14 h-10 md:w-16 md:h-12 object-cover bg-black" muted playsInline autoPlay />
            <span className="absolute bottom-0.5 right-0.5 status-dot status-dot-live h-1.5 w-1.5" />
          </div>
        </div>
      </header>

      <div className={cn('flex-1 flex', examLocked && 'pointer-events-none select-none opacity-60')}>
        <aside className="hidden lg:flex w-56 border-r flex-col p-4 bg-background-secondary">
          <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-3">Questions</p>
          <div className="grid grid-cols-4 gap-2">
            {exam.questions.map((question, i) => (
              <button
                key={question.id}
                type="button"
                onClick={() => setCurrent(i)}
                className={cn(
                  'relative h-9 rounded-lg text-xs font-medium border transition-all',
                  current === i && 'bg-primary text-primary-foreground border-primary',
                  answers[question.id] !== undefined && current !== i && 'bg-success/10 border-success/30 text-success',
                  !answers[question.id] && current !== i && 'hover:bg-muted',
                  flagged.has(question.id) && 'ring-2 ring-warning',
                )}
              >
                {i + 1}
                {flagged.has(question.id) && (
                  <Flag className="absolute -top-1 -right-1 h-3 w-3 text-warning" />
                )}
              </button>
            ))}
          </div>
        </aside>

        <main className="flex-1 p-4 md:p-8 max-w-3xl mx-auto w-full">
          <motion.div
            key={q.id}
            initial={{ opacity: 0, x: 12 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.2 }}
          >
            <div className="flex items-center justify-between mb-6">
              <Badge variant="secondary">Question {current + 1} of {exam.questions.length}</Badge>
              <div className="flex items-center gap-2">
                <Badge variant="outline">{q.type}</Badge>
                <Badge variant="outline">{q.points} pts</Badge>
                <Button variant="ghost" size="icon-sm" onClick={() => toggleFlag(q.id)}>
                  <Flag className={cn('h-4 w-4', flagged.has(q.id) && 'fill-warning text-warning')} />
                </Button>
              </div>
            </div>

            <h2 className="text-xl font-semibold leading-relaxed mb-8">{q.prompt}</h2>

            {(q.type === 'MCQ' || q.type === 'TRUE_FALSE') && objectiveOptions.length ? (
              <div className="space-y-3">
                {objectiveOptions.map((opt, i) => {
                  const value = q.type === 'TRUE_FALSE' ? i === 0 : i;
                  return (
                  <label
                    key={i}
                    className={cn(
                      'flex items-center gap-3 p-4 rounded-xl border cursor-pointer transition-all',
                      answers[q.id] === value ? 'border-primary bg-primary/5 shadow-soft' : 'hover:bg-muted/50',
                    )}
                  >
                    <div className={cn(
                      'h-5 w-5 rounded-full border-2 flex items-center justify-center shrink-0',
                      answers[q.id] === value ? 'border-primary' : 'border-muted-foreground/30',
                    )}>
                      {answers[q.id] === value && <Circle className="h-2.5 w-2.5 fill-primary text-primary" />}
                    </div>
                    <input type="radio" name={q.id} className="sr-only" checked={answers[q.id] === value} onChange={() => setAnswers((a) => ({ ...a, [q.id]: value }))} />
                    <span className="text-sm">{opt}</span>
                  </label>
                  );
                })}
              </div>
            ) : q.type === 'MULTI_SELECT' && objectiveOptions.length ? (
              <div className="space-y-3">
                {objectiveOptions.map((opt, i) => {
                  const selected = Array.isArray(answers[q.id]) && (answers[q.id] as number[]).includes(i);
                  return (
                    <label
                      key={i}
                      className={cn(
                        'flex items-center gap-3 p-4 rounded-xl border cursor-pointer transition-all',
                        selected ? 'border-primary bg-primary/5 shadow-soft' : 'hover:bg-muted/50',
                      )}
                    >
                      <input
                        type="checkbox"
                        className="h-4 w-4"
                        checked={selected}
                        onChange={() => setAnswers((currentAnswers) => {
                          const currentValues = Array.isArray(currentAnswers[q.id]) ? currentAnswers[q.id] as number[] : [];
                          const next = selected ? currentValues.filter((value) => value !== i) : [...currentValues, i];
                          return { ...currentAnswers, [q.id]: next.sort((left, right) => left - right) };
                        })}
                      />
                      <span className="text-sm">{opt}</span>
                    </label>
                  );
                })}
              </div>
            ) : q.type === 'CODING' ? (
              <div className="space-y-3">
                <textarea
                  className="w-full h-64 font-mono text-sm border rounded-xl p-4 bg-card focus:outline-none focus:ring-2 focus:ring-ring"
                  value={String(answers[q.id] || (q.options as { codeTemplate?: string })?.codeTemplate || '')}
                  onChange={(e) => setAnswers((a) => ({ ...a, [q.id]: e.target.value }))}
                  placeholder="function solution(input) { ... }"
                  spellCheck={false}
                />
                <Button
                  variant="outline"
                  size="sm"
                  onClick={async () => {
                    const code = String(answers[q.id] || '');
                    const opts = q.options as { testCases?: { input: unknown; expected: unknown; public?: boolean }[] };
                    const cases = opts?.testCases || [];
                    if (!cases.length) { setRunResult('No public test cases configured'); return; }
                    try {
                      const res = await api.runCoding(token!, code, cases, true);
                      setRunResult(`${res.passed}/${res.total} test cases passed`);
                    } catch (e) {
                      setRunResult(e instanceof Error ? e.message : 'Run failed');
                    }
                  }}
                >
                  Run tests
                </Button>
                {runResult && <p className="text-sm text-muted-foreground">{runResult}</p>}
              </div>
            ) : q.type === 'SQL' ? (
              <div className="space-y-3">
                {(q.options as { sqlSchema?: string })?.sqlSchema && (
                  <pre className="text-xs bg-muted p-3 rounded-lg overflow-x-auto">{(q.options as { sqlSchema: string }).sqlSchema}</pre>
                )}
                <textarea
                  className="w-full h-40 font-mono text-sm border rounded-xl p-4 bg-card"
                  value={String(answers[q.id] || '')}
                  onChange={(e) => setAnswers((a) => ({ ...a, [q.id]: e.target.value }))}
                  placeholder="SELECT ..."
                  spellCheck={false}
                />
              </div>
            ) : (
              <textarea
                className="w-full h-40 border rounded-xl p-4 bg-card focus:outline-none focus:ring-2 focus:ring-ring resize-none"
                value={String(answers[q.id] || '')}
                onChange={(e) => setAnswers((a) => ({ ...a, [q.id]: e.target.value }))}
              />
            )}
          </motion.div>

          <div className="flex justify-between mt-10 pt-6 border-t">
            <Button variant="outline" className="rounded-lg" disabled={current === 0} onClick={() => setCurrent((c) => c - 1)}>
              <ChevronLeft className="h-4 w-4 mr-1" /> Previous
            </Button>
            {current < exam.questions.length - 1 ? (
              <Button className="rounded-lg" onClick={() => setCurrent((c) => c + 1)}>
                Next <ChevronRight className="h-4 w-4 ml-1" />
              </Button>
            ) : (
              <Button className="rounded-lg" onClick={handleSubmit} disabled={submitting}>
                {submitting ? 'Submitting…' : 'Submit exam'}
              </Button>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
