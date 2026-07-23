'use client';

import { io, Socket } from 'socket.io-client';

const WS = process.env.NEXT_PUBLIC_WS_URL || 'http://localhost:4000';

let socket: Socket | null = null;
let socketToken: string | null = null;
let joinedSessionId: string | null = null;
let joinedAttemptId: string | null = null;
let reconnectBound = false;

function bindReconnect(s: Socket) {
  if (reconnectBound) return;
  reconnectBound = true;
  s.on('connect', () => {
    if (joinedSessionId) s.emit('join:session', joinedSessionId);
    if (joinedAttemptId) s.emit('join:attempt', joinedAttemptId);
  });
}

export function getSocket(token: string) {
  if (socket && socketToken !== token) {
    socket.disconnect();
    socket = null;
    socketToken = null;
    joinedSessionId = null;
    joinedAttemptId = null;
    reconnectBound = false;
  }
  if (!socket) {
    socketToken = token;
    socket = io(`${WS}/realtime`, {
      auth: { token },
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: 20,
      reconnectionDelay: 1000,
    });
    bindReconnect(socket);
  }
  return socket;
}

export function disconnectSocket() {
  socket?.disconnect();
  socket = null;
  socketToken = null;
  joinedSessionId = null;
  joinedAttemptId = null;
  reconnectBound = false;
}

export function joinSession(token: string, sessionId: string) {
  const s = getSocket(token);
  joinedSessionId = sessionId;
  s.emit('join:session', sessionId);
  return s;
}

export function joinAttempt(token: string, attemptId: string) {
  const s = getSocket(token);
  joinedAttemptId = attemptId;
  s.emit('join:attempt', attemptId);
  return s;
}
