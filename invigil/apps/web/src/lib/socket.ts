'use client';

import { io, Socket } from 'socket.io-client';

const WS = process.env.NEXT_PUBLIC_WS_URL || 'http://localhost:4000';

let socket: Socket | null = null;
let socketToken: string | null = null;

export function getSocket(token: string) {
  if (socket && socketToken !== token) {
    socket.disconnect();
    socket = null;
    socketToken = null;
  }
  if (!socket) {
    socketToken = token;
    socket = io(`${WS}/realtime`, {
      auth: { token },
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: 10,
    });
  }
  return socket;
}

export function disconnectSocket() {
  socket?.disconnect();
  socket = null;
  socketToken = null;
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
