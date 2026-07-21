'use client';

import { io, Socket } from 'socket.io-client';

const WS = process.env.NEXT_PUBLIC_WS_URL || 'http://localhost:4000';

let socket: Socket | null = null;

export function getSocket(token: string) {
  if (!socket) {
    socket = io(`${WS}/realtime`, { auth: { token }, transports: ['websocket', 'polling'] });
  }
  return socket;
}

export function joinSession(token: string, sessionId: string) {
  const s = getSocket(token);
  s.emit('join:session', sessionId);
  return s;
}

export function joinAttempt(token: string, attemptId: string) {
  const s = getSocket(token);
  s.emit('join:attempt', attemptId);
  return s;
}
