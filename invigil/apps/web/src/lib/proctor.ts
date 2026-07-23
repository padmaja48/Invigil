'use client';

import { api } from '@/lib/api';
import {
  captureAudioClip,
  captureEvidenceFrame,
  faceBoxesFromDetector,
  noFaceBannerBox,
  type EvidenceBox,
  type EvidenceMeta,
} from '@/lib/proctor-evidence';

type ProctorOptions = {
  level?: string;
  onNudge?: (type: string, msg: string) => void;
  onFlag?: (type: string, msg: string) => void;
};

type FaceDetectorLike = { detect: (source: CanvasImageSource) => Promise<{ boundingBox: DOMRectReadOnly }[]> };

type OfflineIncident = {
  type: string;
  detail?: string;
  evidence?: string;
  evidenceMeta?: EvidenceMeta;
  audioEvidence?: string;
};

type CocoDetector = {
  detect: (input: HTMLVideoElement, maxNumBoxes?: number) => Promise<{ class: string; score: number; bbox: [number, number, number, number] }[]>;
};

declare global {
  interface Window {
    FaceDetector?: new (opts?: { fastMode?: boolean }) => FaceDetectorLike;
  }
}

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
  private offlineQueue: OfflineIncident[] = [];
  private faceTimer: ReturnType<typeof setInterval> | null = null;
  private gazeTimer: ReturnType<typeof setInterval> | null = null;
  private audioTimer: ReturnType<typeof setInterval> | null = null;
  private tfTimer: ReturnType<typeof setInterval> | null = null;
  private objectTimer: ReturnType<typeof setInterval> | null = null;
  private audioCtx: AudioContext | null = null;
  private restoreDisplayMedia: (() => void) | null = null;
  private videoEl: HTMLVideoElement | null = null;
  private tfModel: { estimateFaces: (input: HTMLVideoElement) => Promise<{ keypoints?: { x: number; y: number; name?: string }[] }[]> } | null = null;
  private cocoModel: CocoDetector | null = null;
  private audioRecording = false;
  private lastLoggedAt: Record<string, number> = {};
  private flushTimer: ReturnType<typeof setInterval> | null = null;
  private readonly COOLDOWN_MS: Record<string, number> = {
    phone_detected: 20000,
    face_absent: 15000,
    multi_face: 15000,
    gaze_away: 15000,
    audio_anomaly: 20000,
    tab_switch: 8000,
    window_blur: 8000,
  };

  constructor(attemptId: string, token: string, opts: ProctorOptions = {}) {
    this.attemptId = attemptId;
    this.token = token;
    this.level = opts.level || 'high';
    this.onNudge = opts.onNudge || (() => {});
    this.onFlag = opts.onFlag || (() => {});
  }

  getStream() {
    return this.stream;
  }

  /** Bind (or re-bind) the preview video element after it mounts. */
  async attachVideo(videoEl: HTMLVideoElement) {
    this.videoEl = videoEl;
    if (!this.stream) return;
    videoEl.srcObject = this.stream;
    await videoEl.play().catch(() => {});
  }

  async start(videoEl?: HTMLVideoElement) {
    this.running = true;
    this.videoEl = videoEl || null;
    this.bindConnectivity();
    if (this.flushTimer) clearInterval(this.flushTimer);
    this.flushTimer = setInterval(() => void this.flushOfflineQueue(), 5000);

    if (this.level !== 'low') {
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
          audio: this.level === 'high',
        });
        if (videoEl) {
          videoEl.srcObject = this.stream;
          await videoEl.play().catch(() => {});
        }
        this.startFaceWatch();
        this.startGazeProxy();
        void this.loadTensorFlowFaceModel();
        void this.loadObjectDetection();
        if (this.stream.getAudioTracks().length) this.startAudioWatch();
      } catch {
        await this.log('no_camera', 'Camera permission denied or unavailable');
      }
    }

    this.bindEnvironmentWatchers();
    this.detectVM();
    return this.stream;
  }

  stop() {
    this.running = false;
    this.handlers.forEach(({ target, type, fn }) => target.removeEventListener(type, fn));
    this.handlers = [];
    this.stream?.getTracks().forEach((t) => t.stop());
    if (this.videoEl) {
      this.videoEl.srcObject = null;
    }
    this.stream = null;
    this.videoEl = null;
    if (this.faceTimer) clearInterval(this.faceTimer);
    if (this.gazeTimer) clearInterval(this.gazeTimer);
    if (this.audioTimer) clearInterval(this.audioTimer);
    if (this.tfTimer) clearInterval(this.tfTimer);
    if (this.objectTimer) clearInterval(this.objectTimer);
    if (this.flushTimer) clearInterval(this.flushTimer);
    this.faceTimer = null;
    this.gazeTimer = null;
    this.audioTimer = null;
    this.tfTimer = null;
    this.objectTimer = null;
    this.flushTimer = null;
    this.audioCtx?.close().catch(() => {});
    this.audioCtx = null;
    this.restoreDisplayMedia?.();
    this.restoreDisplayMedia = null;
  }

  private bindConnectivity() {
    this.on(window, 'online', () => this.flushOfflineQueue());
  }

  private async flushOfflineQueue() {
    if (!this.offlineQueue.length) return;
    const batch = this.offlineQueue.splice(0);
    try {
      await api.syncProctorEvents(this.token, this.attemptId, batch);
    } catch {
      this.offlineQueue.unshift(...batch);
    }
  }

  private bindEnvironmentWatchers() {
    this.on(document, 'visibilitychange', () => {
      if (document.hidden) this.nudgeThenFlag('tab_switch', 'Switched away from exam tab', 'TAB SWITCH DETECTED');
    });
    this.on(window, 'blur', () => this.nudgeThenFlag('window_blur', 'Exam window lost focus', 'WINDOW BLUR DETECTED'));
    this.on(document, 'fullscreenchange', () => {
      if (!document.fullscreenElement) {
        void this.logWithSnapshot('fullscreen_exit', 'Left fullscreen', 'FULLSCREEN EXIT');
      }
    });
    this.on(document, 'copy', (e) => {
      if (this.level === 'high') e.preventDefault();
      void this.logWithSnapshot('copy', 'Copy attempt', 'COPY ATTEMPT BLOCKED');
    });
    this.on(document, 'paste', (e) => {
      e.preventDefault();
      void this.logWithSnapshot('paste', 'Paste blocked', 'PASTE BLOCKED');
    });
    this.on(document, 'contextmenu', (e) => {
      if (this.level === 'high') e.preventDefault();
    });
    this.on(document, 'keydown', (e) => {
      const ev = e as KeyboardEvent;
      if ((ev.ctrlKey || ev.metaKey) && ['c', 'v', 'p', 's'].includes(ev.key.toLowerCase())) {
        ev.preventDefault();
        void this.logWithSnapshot('shortcut_blocked', ev.key, 'SHORTCUT BLOCKED');
      }
      if (ev.key === 'F12' || (ev.ctrlKey && ev.shiftKey && ev.key === 'I')) {
        ev.preventDefault();
        void this.logWithSnapshot('devtools_attempt', 'DevTools shortcut blocked', 'DEVTOOLS BLOCKED');
      }
    });

    if (navigator.mediaDevices?.getDisplayMedia) {
      const orig = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getDisplayMedia = async () => {
        void this.logWithSnapshot('screen_capture', 'Screen recording attempt blocked', 'SCREEN CAPTURE BLOCKED');
        throw new DOMException('Screen capture is disabled during the exam', 'NotAllowedError');
      };
      this.restoreDisplayMedia = () => {
        navigator.mediaDevices.getDisplayMedia = orig;
      };
    }
  }

  private detectVM() {
    const hints: string[] = [];
    if (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 2) hints.push('low cores');
    if ('deviceMemory' in navigator && (navigator as Navigator & { deviceMemory?: number }).deviceMemory! <= 2) hints.push('low memory');
    const ua = navigator.userAgent.toLowerCase();
    if (ua.includes('virtualbox') || ua.includes('vmware') || ua.includes('qemu')) hints.push('vm ua');
    if (screen.width <= 1024 && screen.height <= 768) hints.push('vm resolution');
    if (hints.length >= 2) void this.logWithSnapshot('vm_detected', `VM indicators: ${hints.join(', ')}`, 'VM DETECTED');
  }

  private startFaceWatch() {
    if (window.FaceDetector) {
      let detector: FaceDetectorLike;
      try {
        detector = new window.FaceDetector({ fastMode: true });
      } catch {
        return this.startCanvasFaceWatch();
      }
      let absentTicks = 0;
      this.faceTimer = setInterval(async () => {
        const videoEl = this.videoEl;
        if (!this.running || !videoEl || videoEl.readyState < 2) return;
        try {
          const faces = await detector.detect(videoEl);
          if (faces.length === 0) {
            absentTicks++;
            if (absentTicks >= 3) {
              const box = noFaceBannerBox(videoEl);
              void this.nudgeThenFlag(
                'face_absent',
                'No face detected for ~9s',
                'NO FACE DETECTED',
                [box],
              );
              absentTicks = 0;
            }
          } else if (faces.length > 1) {
            const boxes = faceBoxesFromDetector(faces);
            void this.log('multi_face', `${faces.length} faces detected`, boxes, 'MULTIPLE FACES DETECTED');
            absentTicks = 0;
          } else {
            absentTicks = 0;
          }
        } catch {
          /* frame not ready */
        }
      }, 3000);
      return;
    }
    this.startCanvasFaceWatch();
  }

  private startCanvasFaceWatch() {
    let absentTicks = 0;
    this.faceTimer = setInterval(() => {
      const videoEl = this.videoEl;
      if (!this.running || !videoEl || videoEl.readyState < 2) return;
      const score = this.skinToneScore(videoEl);
      if (score < 0.08) {
        absentTicks++;
        if (absentTicks >= 4) {
          const box = noFaceBannerBox(videoEl);
          void this.nudgeThenFlag('face_absent', 'No face detected (vision analysis)', 'NO FACE DETECTED', [box]);
          absentTicks = 0;
        }
      } else {
        absentTicks = 0;
      }
    }, 3000);
  }

  private skinToneScore(videoEl: HTMLVideoElement) {
    const c = document.createElement('canvas');
    c.width = 80;
    c.height = 60;
    const ctx = c.getContext('2d');
    if (!ctx) return 0;
    ctx.drawImage(videoEl, 0, 0, 80, 60);
    const data = ctx.getImageData(0, 0, 80, 60).data;
    let skin = 0;
    let total = 0;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      total++;
      if (r > 60 && g > 40 && b > 20 && r > g && r > b && Math.abs(r - g) > 15) skin++;
    }
    return total ? skin / total : 0;
  }

  private async loadTensorFlowFaceModel() {
    try {
      const tf = await import('@tensorflow/tfjs');
      await import('@tensorflow/tfjs-backend-webgl');
      await tf.setBackend('webgl');
      await tf.ready();
      const faceLandmarks = await import('@tensorflow-models/face-landmarks-detection');
      this.tfModel = await faceLandmarks.createDetector(faceLandmarks.SupportedModels.MediaPipeFaceMesh, {
        runtime: 'tfjs',
        refineLandmarks: true,
        maxFaces: 2,
      });
      let awayTicks = 0;
      this.tfTimer = setInterval(async () => {
        const videoEl = this.videoEl;
        if (!this.running || !this.tfModel || !videoEl || videoEl.readyState < 2) return;
        try {
          const faces = await this.tfModel.estimateFaces(videoEl);
          if (faces.length === 0) return;
          if (faces.length > 1) {
            void this.log('multi_face', `${faces.length} faces (ML)`, [], 'MULTIPLE FACES (ML)');
            return;
          }
          const nose = faces[0].keypoints?.find((k) => k.name === 'noseTip' || k.name === 'nose tip');
          const frameW = videoEl.videoWidth || 640;
          if (nose && Math.abs(nose.x / frameW - 0.5) > 0.32) {
            awayTicks++;
            if (awayTicks >= 4) {
              void this.nudgeThenFlag('gaze_away', 'Gaze diverted from screen (ML)', 'GAZE AWAY DETECTED');
              awayTicks = 0;
            }
          } else {
            awayTicks = 0;
          }
        } catch {
          /* model inference error */
        }
      }, 2500);
    } catch {
      /* TensorFlow unavailable — FaceDetector/canvas fallbacks remain active */
    }
  }

  private async loadObjectDetection() {
    if (this.level !== 'high') return;
    try {
      const coco = await import('@tensorflow-models/coco-ssd');
      this.cocoModel = await coco.load();
      this.objectTimer = setInterval(async () => {
        const videoEl = this.videoEl;
        if (!this.running || !this.cocoModel || !videoEl || videoEl.readyState < 2) return;
        try {
          const predictions = await this.cocoModel.detect(videoEl, 8);
          const phones = predictions.filter((p) =>
            (p.class === 'cell phone' || p.class === 'remote') && p.score >= 0.45,
          );
          if (!phones.length) return;
          const boxes: EvidenceBox[] = phones.map((p) => ({
            label: p.class === 'cell phone' ? 'phone' : p.class,
            x: p.bbox[0],
            y: p.bbox[1],
            w: p.bbox[2],
            h: p.bbox[3],
            confidence: p.score,
          }));
          void this.log('phone_detected', 'Phone-like object detected', boxes, 'PHONE DETECTED');
        } catch {
          /* detection error */
        }
      }, 3500);
    } catch {
      /* coco-ssd unavailable */
    }
  }

  private startGazeProxy() {
    if (!window.FaceDetector) return;
    let detector: FaceDetectorLike;
    try {
      detector = new window.FaceDetector({ fastMode: true });
    } catch {
      return;
    }
    let awayTicks = 0;
    this.gazeTimer = setInterval(async () => {
      const videoEl = this.videoEl;
      if (!this.running || !videoEl || videoEl.readyState < 2) return;
      try {
        const faces = await detector.detect(videoEl);
        if (faces.length === 1) {
          const box = faces[0].boundingBox;
          const cx = box.x + box.width / 2;
          const frameW = videoEl.videoWidth || 640;
          if (Math.abs(cx / frameW - 0.5) > 0.35) {
            awayTicks++;
            if (awayTicks >= 4) {
              void this.nudgeThenFlag('gaze_away', 'Gaze appears diverted from screen', 'GAZE AWAY DETECTED', [faceBoxesFromDetector(faces)[0]]);
              awayTicks = 0;
            }
          } else {
            awayTicks = 0;
          }
        }
      } catch {
        /* ignore */
      }
    }, 2000);
  }

  private startAudioWatch() {
    if (!this.stream) return;
    try {
      this.audioCtx = new AudioContext();
      const source = this.audioCtx.createMediaStreamSource(this.stream);
      const analyser = this.audioCtx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      let loudTicks = 0;
      this.audioTimer = setInterval(() => {
        if (!this.running || this.audioRecording) return;
        analyser.getByteFrequencyData(data);
        const avg = data.reduce((a, b) => a + b, 0) / data.length;
        if (avg > 55) {
          loudTicks++;
          if (loudTicks >= 5) {
            loudTicks = 0;
            void this.logAudioAnomaly(Math.round(avg));
          }
        } else {
          loudTicks = 0;
        }
      }, 1000);
    } catch {
      /* audio analysis unavailable */
    }
  }

  private async logAudioAnomaly(level: number) {
    if (this.audioRecording || !this.stream) return;
    this.audioRecording = true;
    try {
      const [audioEvidence, imageEvidence] = await Promise.all([
        captureAudioClip(this.stream, 4),
        Promise.resolve(captureEvidenceFrame(this.videoEl, [], 'AUDIO ANOMALY DETECTED', 'audio_anomaly')),
      ]);
      await this.log(
        'audio_anomaly',
        `Elevated audio level (${level})`,
        [],
        'AUDIO ANOMALY DETECTED',
        audioEvidence,
        imageEvidence,
      );
    } finally {
      this.audioRecording = false;
    }
  }

  private buildEvidence(
    videoEl: HTMLVideoElement | null | undefined,
    boxes: EvidenceBox[],
    banner: string,
    eventType: string,
    prebuilt?: string,
  ) {
    return prebuilt || captureEvidenceFrame(videoEl, boxes, banner, eventType);
  }

  private buildMeta(type: string, boxes: EvidenceBox[], banner?: string): EvidenceMeta {
    return {
      boxes,
      banner,
      eventType: type,
      capturedAt: new Date().toISOString(),
    };
  }

  private async logWithSnapshot(type: string, detail: string, banner: string) {
    await this.log(type, detail, [], banner);
  }

  private async log(
    type: string,
    detail?: string,
    boxes: EvidenceBox[] = [],
    banner?: string,
    audioEvidence?: string,
    prebuiltImage?: string,
  ) {
    const cooldown = this.COOLDOWN_MS[type] ?? 5000;
    const last = this.lastLoggedAt[type] || 0;
    if (Date.now() - last < cooldown) return;
    this.lastLoggedAt[type] = Date.now();

    this.onFlag(type, detail || type);
    const evidence = this.buildEvidence(this.videoEl, boxes, banner || type.replace(/_/g, ' ').toUpperCase(), type, prebuiltImage);
    const evidenceMeta = this.buildMeta(type, boxes, banner);
    try {
      if (!navigator.onLine) {
        this.offlineQueue.push({ type, detail, evidence, evidenceMeta, audioEvidence });
        return;
      }
      await api.proctorEvent(this.token, this.attemptId, type, detail, evidence, evidenceMeta, audioEvidence);
    } catch {
      this.offlineQueue.push({ type, detail, evidence, evidenceMeta, audioEvidence });
    }
  }

  private async nudgeThenFlag(type: string, msg: string, banner: string, boxes: EvidenceBox[] = []) {
    if (!this.nudged[type]) {
      this.nudged[type] = true;
      this.onNudge(type, msg);
    } else {
      this.onFlag(type, msg);
    }
    await this.log(type, msg, boxes, banner);
  }

  private on(target: EventTarget, type: string, fn: EventListener) {
    target.addEventListener(type, fn);
    this.handlers.push({ target, type, fn });
  }
}
