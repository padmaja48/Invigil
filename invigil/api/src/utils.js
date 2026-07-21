import { SEVERITY_WEIGHTS } from "./constants.js";
import { db } from "./db.js";
import { publishUser } from "./realtime.js";

export function shuffle(arr, seed = null) {
  const a = [...arr];
  if (seed != null) {
    let s = seed;
    const rand = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function computeIntegrityScore(attemptId) {
  const incidents = db.filter("incidents", (i) => i.attemptId === attemptId && i.status !== "dismissed");
  const penalty = incidents.reduce((sum, i) => sum + (SEVERITY_WEIGHTS[i.severity] || 0), 0);
  return Math.max(0, 100 - penalty);
}

export function gradeObjective(q, ans, negativeMarking = 0, optionMap = null) {
  if (ans === undefined || ans === null || ans === "") return { earned: 0, max: q.points };
  const mapped = unmapAnswer(ans, optionMap);
  if (q.type === "mcq") {
    const correct = Number(mapped) === Number(q.correct);
    return { earned: correct ? q.points : (negativeMarking ? -q.points * negativeMarking : 0), max: q.points };
  }
  if (q.type === "multi" && Array.isArray(mapped) && Array.isArray(q.correct)) {
    const a = [...mapped].sort().join(",");
    const c = [...q.correct].sort().join(",");
    const correct = a === c;
    return { earned: correct ? q.points : (negativeMarking ? -q.points * negativeMarking : 0), max: q.points };
  }
  return { earned: 0, max: q.points, needsManual: true };
}

export function unmapAnswer(ans, optionMap) {
  if (!optionMap || !Array.isArray(optionMap)) return ans;
  if (Array.isArray(ans)) return ans.map((i) => optionMap[Number(i)] ?? i);
  const idx = Number(ans);
  return optionMap[idx] ?? ans;
}

export function maxAttemptsForPolicy(policy) {
  if (policy === "once") return 2;
  if (policy === "unlimited") return Infinity;
  return 1;
}

export function notify(userId, type, message, meta = {}) {
  const row = db.insert("notifications", {
    userId, type, message, meta, read: false, sentAt: new Date().toISOString()
  });
  publishUser(userId, "notification", row);
  return row;
}

export function audit(actorId, action, entity, entityId, detail = "") {
  return db.insert("auditLogs", {
    actorId, action, entity, entityId, detail, at: new Date().toISOString()
  });
}

export function sessionConcurrency() {
  const live = db.filter("sessions", (s) => s.status === "live");
  const inProgress = db.filter("attempts", (a) => a.status === "in_progress").length;
  return { liveSessions: live.length, activeAttempts: inProgress };
}

export function admitAttempt(sessionId) {
  const session = db.find("sessions", (s) => s.id === sessionId);
  if (!session) return { admitted: false, reason: "Session not found" };
  const active = db.filter("attempts", (a) => a.sessionId === sessionId && a.status === "in_progress").length;
  const limit = session.concurrentLimit || session.capacity;
  if (active >= limit) return { admitted: false, reason: "Session at concurrent capacity", waitlist: true };
  return { admitted: true, active, limit };
}

export function stripCorrectAnswers(q) {
  const { correct, ...rest } = q;
  return rest;
}

export function applyAccommodations(durationMins, candidateId) {
  const acc = db.find("accommodations", (a) => a.candidateId === candidateId);
  if (!acc) return durationMins;
  return Math.ceil(durationMins * (1 + (acc.extraTimePct || 0) / 100));
}

export function percentile(scores, value) {
  if (!scores.length) return null;
  const below = scores.filter((s) => s < value).length;
  return Math.round((below / scores.length) * 100);
}

export function fireWebhooks(orgId, event, payload) {
  const hooks = db.filter("webhooks", (w) => w.orgId === orgId && w.active && w.events.includes(event));
  for (const h of hooks) {
    db.insert("webhookDeliveries", {
      webhookId: h.id, event, payload, status: "queued", at: new Date().toISOString()
    });
  }
  return hooks.length;
}
