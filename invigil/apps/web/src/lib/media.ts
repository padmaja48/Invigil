'use client';

export function stopMediaStream(stream: MediaStream | null | undefined) {
  stream?.getTracks().forEach((track) => track.stop());
}

export function stopVideoElement(el: HTMLVideoElement | null | undefined) {
  if (!el) return;
  const src = el.srcObject;
  if (src instanceof MediaStream) {
    src.getTracks().forEach((track) => track.stop());
  }
  el.srcObject = null;
}

export function releaseExamMedia(opts: {
  videoEl?: HTMLVideoElement | null;
  precheckVideoEl?: HTMLVideoElement | null;
  precheckStream?: MediaStream | null;
}) {
  stopVideoElement(opts.videoEl);
  stopVideoElement(opts.precheckVideoEl);
  stopMediaStream(opts.precheckStream ?? null);
}
