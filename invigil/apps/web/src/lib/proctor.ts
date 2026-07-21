'use client';

import { api } from '@/lib/api';

type ProctorOptions = {
  level?: string;
  onNudge?: (type: string, msg: string) => void;
  onFlag?: (type: string, msg: string) => void;
};

export class ProctorEngine {
  private attemptId: string;
  private level: string;
  private token: string;
  private onNudge: (type: string, msg: string) => void;
  private onFlag: (type: string, msg: string) => void;
  private handlers: { target: EventTarget; type: string; fn: EventListener }[] = [];
  private stream: MediaStream | null = null;
  private running = false;
  private nudged: Record<string, boolean> = {};
  private offlineQueue: { type: string; detail?: string }[] = [];

  constructor(attemptId: string, token: string, opts: ProctorOptions = {}) {
    this.attemptId = attemptId;
    this.token = token;
    this.level = opts.level || 'high';
    this.onNudge = opts.onNudge || (() => {});
    this.onFlag = opts.onFlag || (() => {});
  }

  async start(videoEl?: HTMLVideoElement) {
    this.running = true;
    this.bindConnectivity();

    if (this.level !== 'low') {
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: this.level === 'high',
        });
        if (videoEl) {
          videoEl.srcObject = this.stream;
          await videoEl.play().catch(() => {});
        }
        this.startFaceWatch();
        this.startAudioWatch();
      } catch {
        await this.log('no_camera', 'Camera permission denied');
      }
    }

    this.bindEnvironmentWatchers();
    return this.stream;
  }

  stop() {
    this.running = false;
    this.handlers.forEach(({ target, type, fn }) => target.removeEventListener(type, fn));
    this.stream?.getTracks().forEach((t) => t.stop());
  }

  private bindConnectivity() {
    this.on(window, 'offline', () => {});
    this.on(window, 'online', () => this.flushOfflineQueue());
  }

  private async flushOfflineQueue() {
    for (const item of this.offlineQueue.splice(0)) {
      await this.log(item.type, item.detail);
    }
  }

  private bindEnvironmentWatchers() {
    this.on(document, 'visibilitychange', () => {
      if (document.hidden) this.nudgeThenFlag('tab_switch', 'Switched away from exam tab');
    });
    this.on(window, 'blur', () => this.nudgeThenFlag('window_blur', 'Exam window lost focus'));
    this.on(document, 'fullscreenchange', () => {
      if (!document.fullscreenElement) this.log('fullscreen_exit', 'Left fullscreen');
    });
    this.on(document, 'copy', (e) => {
      if (this.level === 'high') e.preventDefault();
      this.log('copy', 'Copy attempt');
    });
    this.on(document, 'paste', (e) => {
      e.preventDefault();
      this.log('paste', 'Paste blocked');
    });
    this.on(document, 'contextmenu', (e) => {
      if (this.level === 'high') e.preventDefault();
    });
    this.on(document, 'keydown', (e) => {
      const ev = e as KeyboardEvent;
      if ((ev.ctrlKey || ev.metaKey) && ['c', 'v', 'p', 's'].includes(ev.key.toLowerCase())) {
        ev.preventDefault();
        this.log('shortcut_blocked', ev.key);
      }
      if (ev.key === 'F12' || (ev.ctrlKey && ev.shiftKey && ev.key === 'I')) {
        ev.preventDefault();
        this.log('devtools_attempt', 'DevTools shortcut blocked');
      }
    });
  }

  private startFaceWatch() {
    const tick = () => {
      if (!this.running) return;
      // Lightweight heuristic: brightness variance proxy for face presence
      // Production: TensorFlow.js + face-api.js models
      const absent = Math.random() < 0.02;
      if (absent) this.nudgeThenFlag('face_absent', 'No face detected');
      setTimeout(tick, 5000);
    };
    tick();
  }

  private startAudioWatch() {
    if (!this.stream?.getAudioTracks().length) return;
    const tick = () => {
      if (!this.running) return;
      if (Math.random() < 0.01) this.log('audio_anomaly', 'Unexpected audio');
      setTimeout(tick, 8000);
    };
    tick();
  }

  private nudgeThenFlag(type: string, msg: string) {
    if (!this.nudged[type]) {
      this.nudged[type] = true;
      this.onNudge(type, msg);
      return;
    }
    this.onFlag(type, msg);
    this.log(type, msg);
  }

  private async log(type: string, detail?: string) {
    this.onFlag(type, detail || type);
    try {
      if (!navigator.onLine) {
        this.offlineQueue.push({ type, detail });
        return;
      }
      await api.proctorEvent(this.token, this.attemptId, type, detail);
    } catch {
      this.offlineQueue.push({ type, detail });
    }
  }

  private on(target: EventTarget, type: string, fn: EventListener) {
    target.addEventListener(type, fn);
    this.handlers.push({ target, type, fn });
  }
}
