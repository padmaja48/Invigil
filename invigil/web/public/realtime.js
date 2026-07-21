// Server-Sent Events client for real-time LMS updates.
import { auth } from "./api.js";

const streams = new Map();

export function subscribe(channel, handlers = {}) {
  const key = `${channel}:${auth.token?.slice(0, 8)}`;
  streams.get(key)?.close?.();

  const url = `/api/realtime/${channel}?token=${encodeURIComponent(auth.token || "")}`;
  const es = new EventSource(url);

  for (const [event, fn] of Object.entries(handlers)) {
    es.addEventListener(event, (e) => {
      try { fn(JSON.parse(e.data)); } catch { fn(e.data); }
    });
  }
  es.onmessage = (e) => {
    try { handlers.message?.(JSON.parse(e.data)); } catch { /* ignore */ }
  };

  streams.set(key, es);
  return () => { es.close(); streams.delete(key); };
}

export function subscribeSession(sessionId, handlers) {
  return subscribe(`session/${sessionId}`, handlers);
}

export function subscribeAttempt(attemptId, handlers) {
  return subscribe(`attempt/${attemptId}`, handlers);
}

export function subscribeUser(handlers) {
  return subscribe("user/me", handlers);
}

export function closeAllStreams() {
  for (const es of streams.values()) es.close();
  streams.clear();
}
