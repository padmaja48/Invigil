'use client';

import type { Socket } from 'socket.io-client';

const FPS = Number(process.env.NEXT_PUBLIC_LIVE_MONITOR_FPS || 2);
const INTERVAL_MS = Math.max(500, Math.round(1000 / FPS));

/** Candidate-side: streams webcam frames to invigilator session room. */
export class LiveMonitorPublisher {
  private timer: ReturnType<typeof setInterval> | null = null;
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private running = false;

  constructor(
    private socket: Socket,
    private sessionId: string,
    private attemptId: string,
    private candidateName: string,
    private getVideoEl: () => HTMLVideoElement | null | undefined,
  ) {}

  start() {
    if (this.running) return;
    this.running = true;
    this.announce();
    this.timer = setInterval(() => this.captureAndSend(), INTERVAL_MS);
    this.heartbeat = setInterval(() => this.announce(), 10000);
    void this.captureAndSend();
  }

  stop() {
    const wasRunning = this.running;
    this.running = false;
    if (this.timer) clearInterval(this.timer);
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.timer = null;
    this.heartbeat = null;
    // Always notify invigilators so tiles clear even if publisher never fully started
    if (wasRunning || this.attemptId) {
      this.socket.emit('live:stream-stop', {
        sessionId: this.sessionId,
        attemptId: this.attemptId,
      });
    }
  }

  private announce() {
    this.socket.emit('live:stream-start', {
      sessionId: this.sessionId,
      attemptId: this.attemptId,
      candidateName: this.candidateName,
    });
  }

  private captureAndSend() {
    if (!this.running) return;
    const el = this.getVideoEl();
    if (!el?.videoWidth) return;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 320;
      canvas.height = 240;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(el, 0, 0, canvas.width, canvas.height);
      const frame = canvas.toDataURL('image/jpeg', 0.65);
      this.socket.emit('live:frame', {
        sessionId: this.sessionId,
        attemptId: this.attemptId,
        frame,
      });
    } catch {
      /* capture failed */
    }
  }
}

export type LiveFrameEvent = {
  attemptId: string;
  frame: string;
  at: number;
  candidateName?: string;
};

export type LiveStreamEvent = {
  attemptId: string;
  candidateName?: string;
};

/** Staff-side helpers for live monitor page. */
export function bindLiveMonitorViewer(
  socket: Socket,
  handlers: {
    onFrame: (ev: LiveFrameEvent) => void;
    onStreamStart: (ev: LiveStreamEvent) => void;
    onStreamStop: (ev: LiveStreamEvent) => void;
  },
) {
  const onFrame = (ev: LiveFrameEvent) => handlers.onFrame(ev);
  const onStart = (ev: LiveStreamEvent) => handlers.onStreamStart(ev);
  const onStop = (ev: LiveStreamEvent) => handlers.onStreamStop(ev);
  socket.on('live:frame', onFrame);
  socket.on('live:stream-start', onStart);
  socket.on('live:stream-stop', onStop);
  return () => {
    socket.off('live:frame', onFrame);
    socket.off('live:stream-start', onStart);
    socket.off('live:stream-stop', onStop);
  };
}
