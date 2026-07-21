// In-memory pub/sub for Server-Sent Events. Channels: session:{id}, attempt:{id}, user:{id}, global
import { EventEmitter } from "node:events";

const bus = new EventEmitter();
bus.setMaxListeners(500);

export function publish(channel, event, data) {
  bus.emit(channel, { event, data, at: new Date().toISOString() });
  if (channel !== "global") bus.emit("global", { event, data, channel, at: new Date().toISOString() });
}

export function subscribe(channel, handler) {
  bus.on(channel, handler);
  return () => bus.off(channel, handler);
}

export function publishSession(sessionId, event, data) {
  publish(`session:${sessionId}`, event, data);
}

export function publishAttempt(attemptId, event, data) {
  publish(`attempt:${attemptId}`, event, data);
}

export function publishUser(userId, event, data) {
  publish(`user:${userId}`, event, data);
}
