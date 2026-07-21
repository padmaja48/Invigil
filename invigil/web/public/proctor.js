// ProctorEngine: browser-native integrity monitoring with offline queue,
// audio anomaly detection, gaze proxy, VM heuristics, and evidence capture.
import { api } from "./api.js";

export class ProctorEngine {
  constructor(attemptId, { level = "high", mode = "ai", onNudge = () => {}, onFlag = () => {} } = {}) {
    this.attemptId = attemptId;
    this.level = level;
    this.mode = mode;
    this.onNudge = onNudge;
    this.onFlag = onFlag;
    this.handlers = [];
    this.stream = null;
    this.audioCtx = null;
    this.faceTimer = null;
    this.gazeTimer = null;
    this.audioTimer = null;
    this.nudged = {};
    this.running = false;
    this.offlineQueue = [];
    this.online = navigator.onLine;
  }

  async start(videoEl) {
    this.running = true;
    this._bindConnectivity();

    if (this.level !== "low") {
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: this.level === "high" || this.mode === "hybrid" });
        if (videoEl) { videoEl.srcObject = this.stream; await videoEl.play().catch(() => {}); }
        this._startFaceWatch(videoEl);
        this._startGazeProxy(videoEl);
        if (this.stream.getAudioTracks().length) this._startAudioWatch();
      } catch {
        this._log("no_camera", "Camera permission denied or unavailable");
      }
    }

    this._bindEnvironmentWatchers();
    this._detectVM();
    return this.stream;
  }

  _bindConnectivity() {
    const onOff = () => { this.online = false; };
    const onOn = async () => {
      this.online = true;
      await this._flushOfflineQueue();
    };
    this._on(window, "offline", onOff);
    this._on(window, "online", onOn);
  }

  async _flushOfflineQueue() {
    if (!this.offlineQueue.length) return;
    try {
      await api.post(`/attempts/${this.attemptId}/sync`, { queue: this.offlineQueue });
      this.offlineQueue = [];
    } catch { /* retry later */ }
  }

  _bindEnvironmentWatchers() {
    this._on(document, "visibilitychange", () => {
      if (document.hidden) this._nudgeThenFlag("tab_switch", "Switched away from the exam tab");
    });
    this._on(window, "blur", () => this._nudgeThenFlag("window_blur", "Exam window lost focus"));
    this._on(document, "fullscreenchange", () => {
      if (!document.fullscreenElement) this._log("fullscreen_exit", "Left full-screen mode");
    });
    this._on(document, "copy", (e) => {
      if (this.level === "high") e.preventDefault();
      this._log("copy", "Copied content from the exam");
    });
    this._on(document, "paste", (e) => {
      e.preventDefault();
      this._log("paste", "Pasted content into an answer");
    });
    this._on(document, "keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && ["c", "v", "p", "s"].includes(e.key.toLowerCase())) {
        e.preventDefault();
      }
    });
    if (this.level === "high") this._on(document, "contextmenu", (e) => e.preventDefault());

    // Screen capture block (best-effort)
    if (navigator.mediaDevices?.getDisplayMedia) {
      const orig = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getDisplayMedia = async (...args) => {
        this._log("screen_capture", "Screen recording attempt blocked");
        throw new DOMException("Screen capture is disabled during the exam", "NotAllowedError");
      };
      this._restoreDisplayMedia = () => { navigator.mediaDevices.getDisplayMedia = orig; };
    }
  }

  _detectVM() {
    const hints = [];
    if (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 2) hints.push("low cores");
    if (navigator.deviceMemory && navigator.deviceMemory <= 2) hints.push("low memory");
    const ua = navigator.userAgent.toLowerCase();
    if (ua.includes("virtualbox") || ua.includes("vmware") || ua.includes("qemu")) hints.push("vm ua");
    if (screen.width <= 1024 && screen.height <= 768) hints.push("vm resolution");
    if (hints.length >= 2) this._log("vm_detected", `VM indicators: ${hints.join(", ")}`);
  }

  _startFaceWatch(videoEl) {
    if (!("FaceDetector" in window) || !videoEl) return;
    let detector;
    try { detector = new window.FaceDetector({ fastMode: true }); } catch { return; }
    let absentTicks = 0;
    this.faceTimer = setInterval(async () => {
      if (!this.running || videoEl.readyState < 2) return;
      try {
        const faces = await detector.detect(videoEl);
        if (faces.length === 0) {
          absentTicks++;
          if (absentTicks === 3) this._log("face_absent", "No face detected for ~9s", this._captureFrame(videoEl));
        } else if (faces.length > 1) {
          this._log("multi_face", `${faces.length} faces detected in frame`, this._captureFrame(videoEl));
          absentTicks = 0;
        } else absentTicks = 0;
      } catch { /* frame not ready */ }
    }, 3000);
  }

  _startGazeProxy(videoEl) {
    if (!("FaceDetector" in window) || !videoEl) return;
    let detector;
    try { detector = new window.FaceDetector({ fastMode: true }); } catch { return; }
    let awayTicks = 0;
    this.gazeTimer = setInterval(async () => {
      if (!this.running || videoEl.readyState < 2) return;
      try {
        const faces = await detector.detect(videoEl);
        if (faces.length === 1) {
          const box = faces[0].boundingBox;
          const cx = box.x + box.width / 2;
          const frameW = videoEl.videoWidth || 640;
          const offCenter = Math.abs(cx / frameW - 0.5) > 0.35;
          if (offCenter) {
            awayTicks++;
            if (awayTicks >= 4) this._nudgeThenFlag("gaze_away", "Gaze appears diverted from screen");
          } else awayTicks = 0;
        }
      } catch { /* ignore */ }
    }, 2000);
  }

  _startAudioWatch() {
    try {
      this.audioCtx = new AudioContext();
      const source = this.audioCtx.createMediaStreamSource(this.stream);
      const analyser = this.audioCtx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      let loudTicks = 0;
      this.audioTimer = setInterval(() => {
        if (!this.running) return;
        analyser.getByteFrequencyData(data);
        const avg = data.reduce((a, b) => a + b, 0) / data.length;
        if (avg > 60) {
          loudTicks++;
          if (loudTicks >= 5) this._log("audio_anomaly", `Elevated audio level detected (${Math.round(avg)})`);
        } else loudTicks = 0;
      }, 1000);
    } catch { /* audio analysis unavailable */ }
  }

  _captureFrame(videoEl) {
    if (!videoEl?.videoWidth) return null;
    try {
      const c = document.createElement("canvas");
      c.width = 160; c.height = 120;
      c.getContext("2d").drawImage(videoEl, 0, 0, 160, 120);
      return c.toDataURL("image/jpeg", 0.5);
    } catch { return null; }
  }

  _nudgeThenFlag(type, message) {
    if (!this.nudged[type] && this.level !== "high") {
      this.nudged[type] = true;
      this.onNudge(message);
      return;
    }
    this._log(type, message);
  }

  async _log(type, detail, evidence = null) {
    this.onFlag({ type, detail });
    const payload = {
      attemptId: this.attemptId, type, detail,
      evidence, clientId: `${type}-${Date.now()}`
    };
    if (!this.online) {
      this.offlineQueue.push({ incidents: [payload] });
      return;
    }
    try { await api.post("/proctoring/incidents", payload); }
    catch {
      this.offlineQueue.push({ incidents: [payload] });
    }
  }

  _on(target, event, fn) {
    target.addEventListener(event, fn);
    this.handlers.push([target, event, fn]);
  }

  stop() {
    this.running = false;
    clearInterval(this.faceTimer);
    clearInterval(this.gazeTimer);
    clearInterval(this.audioTimer);
    this.audioCtx?.close().catch(() => {});
    this.handlers.forEach(([t, e, f]) => t.removeEventListener(e, f));
    this.handlers = [];
    if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
    this._restoreDisplayMedia?.();
    this._flushOfflineQueue();
  }
}
