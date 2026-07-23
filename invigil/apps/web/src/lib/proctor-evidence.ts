'use client';

export type EvidenceBox = {
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  confidence?: number;
};

export type EvidenceMeta = {
  boxes?: EvidenceBox[];
  banner?: string;
  capturedAt?: string;
  eventType?: string;
};

/** Capture webcam frame with optional bounding boxes and event banner baked in. */
export function captureEvidenceFrame(
  videoEl: HTMLVideoElement | null | undefined,
  boxes: EvidenceBox[] = [],
  banner?: string,
  eventType?: string,
): string | undefined {
  if (!videoEl?.videoWidth) return undefined;
  try {
    const srcW = videoEl.videoWidth;
    const srcH = videoEl.videoHeight;
    const maxW = 640;
    const scale = srcW > maxW ? maxW / srcW : 1;
    const w = Math.round(srcW * scale);
    const h = Math.round(srcH * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    ctx.drawImage(videoEl, 0, 0, w, h);

    for (const box of boxes) {
      const bx = box.x * scale;
      const by = box.y * scale;
      const bw = box.w * scale;
      const bh = box.h * scale;
      ctx.strokeStyle = box.label === 'face' ? '#22c55e' : '#ef4444';
      ctx.lineWidth = 3;
      ctx.strokeRect(bx, by, bw, bh);

      const label = box.confidence != null
        ? `${box.label} ${Math.round(box.confidence * 100)}%`
        : box.label;
      ctx.font = 'bold 14px system-ui,sans-serif';
      const tw = ctx.measureText(label).width;
      ctx.fillStyle = box.label === 'face' ? '#22c55e' : '#ef4444';
      ctx.fillRect(bx, Math.max(0, by - 22), tw + 10, 22);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(label, bx + 5, Math.max(16, by - 6));
    }

    if (banner) {
      ctx.font = 'bold 16px system-ui,sans-serif';
      const tw = ctx.measureText(banner).width;
      ctx.fillStyle = 'rgba(239, 68, 68, 0.9)';
      ctx.fillRect(8, h - 44, tw + 24, 32);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(banner, 20, h - 22);
    }

    const ts = new Date().toLocaleTimeString();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.65)';
    ctx.fillRect(w - 190, 8, 182, 24);
    ctx.fillStyle = '#ffffff';
    ctx.font = '12px system-ui,sans-serif';
    ctx.fillText(`${eventType || 'alert'} · ${ts}`, w - 182, 24);

    return canvas.toDataURL('image/jpeg', 0.7);
  } catch {
    return undefined;
  }
}

/** Record a short audio clip from the mic track as a WebM data URL. */
export function captureAudioClip(stream: MediaStream | null, seconds = 4): Promise<string | undefined> {
  const track = stream?.getAudioTracks()[0];
  if (!track) return Promise.resolve(undefined);

  return new Promise((resolve) => {
    try {
      const audioStream = new MediaStream([track]);
      const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : 'audio/webm';
      const recorder = new MediaRecorder(audioStream, { mimeType: mime });
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      recorder.onstop = () => {
        if (!chunks.length) {
          resolve(undefined);
          return;
        }
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => resolve(undefined);
        reader.readAsDataURL(new Blob(chunks, { type: mime }));
      };
      recorder.start(250);
      window.setTimeout(() => {
        if (recorder.state !== 'inactive') recorder.stop();
      }, seconds * 1000);
    } catch {
      resolve(undefined);
    }
  });
}

export function faceBoxesFromDetector(faces: { boundingBox: DOMRectReadOnly }[]): EvidenceBox[] {
  return faces.map((f) => ({
    label: 'face',
    x: f.boundingBox.x,
    y: f.boundingBox.y,
    w: f.boundingBox.width,
    h: f.boundingBox.height,
  }));
}

export function noFaceBannerBox(videoEl: HTMLVideoElement): EvidenceBox {
  const w = videoEl.videoWidth || 640;
  const h = videoEl.videoHeight || 480;
  const bw = Math.round(w * 0.35);
  const bh = Math.round(h * 0.45);
  return {
    label: 'no face',
    x: Math.round((w - bw) / 2),
    y: Math.round((h - bh) / 2),
    w: bw,
    h: bh,
  };
}
