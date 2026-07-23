'use client';

import type { Socket } from 'socket.io-client';

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  ...(process.env.NEXT_PUBLIC_TURN_URL
    ? [{
        urls: process.env.NEXT_PUBLIC_TURN_URL,
        username: process.env.NEXT_PUBLIC_TURN_USER,
        credential: process.env.NEXT_PUBLIC_TURN_PASS,
      }]
    : []),
];

/** Candidate publishes webcam to invigilator via WebRTC (1 viewer at a time per watch request). */
export class LiveWebRtcPublisher {
  private pc: RTCPeerConnection | null = null;
  private stream: MediaStream | null = null;
  private running = false;
  private cleanupFns: (() => void)[] = [];

  constructor(
    private socket: Socket,
    private sessionId: string,
    private attemptId: string,
    private getStream: () => MediaStream | null | undefined,
  ) {}

  start() {
    if (this.running) return;
    this.running = true;
    const onWatch = async (msg: { attemptId: string; sessionId: string; viewerId: string }) => {
      if (msg.attemptId !== this.attemptId || msg.sessionId !== this.sessionId) return;
      await this.startOffer(msg.viewerId);
    };
    this.socket.on('live:webrtc-watch', onWatch);
    this.cleanupFns.push(() => this.socket.off('live:webrtc-watch', onWatch));

    const onAnswer = async (msg: { attemptId: string; sdp: string; viewerId: string }) => {
      if (msg.attemptId !== this.attemptId || !this.pc) return;
      await this.pc.setRemoteDescription({ type: 'answer', sdp: msg.sdp });
    };
    this.socket.on('live:webrtc-answer', onAnswer);
    this.cleanupFns.push(() => this.socket.off('live:webrtc-answer', onAnswer));

    const onIce = async (msg: { attemptId: string; candidate: RTCIceCandidateInit; fromUserId: string }) => {
      if (msg.attemptId !== this.attemptId || !this.pc) return;
      try {
        await this.pc.addIceCandidate(msg.candidate);
      } catch {
        /* ignore stale ice */
      }
    };
    this.socket.on('live:webrtc-ice', onIce);
    this.cleanupFns.push(() => this.socket.off('live:webrtc-ice', onIce));
  }

  stop() {
    this.running = false;
    this.cleanupFns.forEach((fn) => fn());
    this.cleanupFns = [];
    this.pc?.close();
    this.pc = null;
    this.stream = null;
  }

  private async startOffer(viewerId: string) {
    this.stream = this.getStream() || null;
    if (!this.stream) return;
    this.pc?.close();
    this.pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    this.stream.getTracks().forEach((t) => this.pc!.addTrack(t, this.stream!));
    this.pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        this.socket.emit('live:webrtc-ice', {
          attemptId: this.attemptId,
          candidate: ev.candidate.toJSON(),
          targetUserId: viewerId,
        });
      }
    };
    const offer = await this.pc.createOffer();
    await this.pc.setLocalDescription(offer);
    this.socket.emit('live:webrtc-offer', {
      attemptId: this.attemptId,
      sessionId: this.sessionId,
      sdp: offer.sdp,
      viewerId,
    });
  }
}

/** Invigilator subscribes to WebRTC feed for selected attempt. */
export class LiveWebRtcViewer {
  private pc: RTCPeerConnection | null = null;
  private cleanupFns: (() => void)[] = [];

  constructor(
    private socket: Socket,
    private attemptId: string,
    private sessionId: string,
    private onStream: (stream: MediaStream) => void,
  ) {}

  watch() {
    this.stop();
    const onOffer = async (msg: { attemptId: string; sdp: string; candidateId: string }) => {
      if (msg.attemptId !== this.attemptId) return;
      this.pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      this.pc.ontrack = (ev) => {
        if (ev.streams[0]) this.onStream(ev.streams[0]);
      };
      this.pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          this.socket.emit('live:webrtc-ice', {
            attemptId: this.attemptId,
            candidate: ev.candidate.toJSON(),
            targetUserId: msg.candidateId,
          });
        }
      };
      await this.pc.setRemoteDescription({ type: 'offer', sdp: msg.sdp });
      const answer = await this.pc.createAnswer();
      await this.pc.setLocalDescription(answer);
      this.socket.emit('live:webrtc-answer', {
        attemptId: this.attemptId,
        sdp: answer.sdp,
        candidateId: msg.candidateId,
      });
    };
    this.socket.on('live:webrtc-offer', onOffer);
    this.cleanupFns.push(() => this.socket.off('live:webrtc-offer', onOffer));

    const onIce = async (msg: { attemptId: string; candidate: RTCIceCandidateInit }) => {
      if (msg.attemptId !== this.attemptId || !this.pc) return;
      try {
        await this.pc.addIceCandidate(msg.candidate);
      } catch {
        /* ignore */
      }
    };
    this.socket.on('live:webrtc-ice', onIce);
    this.cleanupFns.push(() => this.socket.off('live:webrtc-ice', onIce));

    this.socket.emit('live:webrtc-watch', { attemptId: this.attemptId, sessionId: this.sessionId });
  }

  stop() {
    this.cleanupFns.forEach((fn) => fn());
    this.cleanupFns = [];
    this.pc?.close();
    this.pc = null;
  }
}
