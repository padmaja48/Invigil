import { Router } from "express";
import { db } from "../db.js";
import { authenticate, requireRole } from "../auth.js";
import { INCIDENT_CATALOG } from "../constants.js";
import { computeIntegrityScore, audit, fireWebhooks } from "../utils.js";
import { publishSession, publishAttempt } from "../realtime.js";

const router = Router();
router.use(authenticate);

router.post("/incidents", (req, res) => {
  const { attemptId, type, detail, evidence, clientId } = req.body || {};
  const attempt = db.find("attempts", (a) => a.id === attemptId);
  if (!attempt) return res.status(404).json({ error: "Attempt not found" });
  if (attempt.candidateId !== req.user.id && req.user.role === "candidate")
    return res.status(403).json({ error: "Not your attempt" });

  if (clientId && db.find("incidents", (i) => i.clientId === clientId))
    return res.json({ deduplicated: true });

  const meta = INCIDENT_CATALOG[type] || { severity: "low", label: type };
  const incident = db.insert("incidents", {
    attemptId,
    candidateId: attempt.candidateId,
    sessionId: attempt.sessionId,
    type,
    severity: meta.severity,
    reason: meta.label,
    detail: detail || "",
    evidence: evidence || null,
    clientId: clientId || null,
    status: "active",
    at: new Date().toISOString(),
    disputed: false,
    disputeNote: "",
    reviewStatus: "pending"
  });

  const session = attempt.sessionId && db.find("sessions", (s) => s.id === attempt.sessionId);
  const mode = session?.proctorMode || "ai";
  if (mode === "hybrid" || mode === "live") {
    db.insert("proctorQueue", {
      incidentId: incident.id,
      attemptId,
      sessionId: attempt.sessionId,
      severity: meta.severity,
      status: "queued",
      assignedProctorId: null,
      queuedAt: new Date().toISOString()
    });
  }

  db.update("attempts", attempt.id, { integrityScore: computeIntegrityScore(attempt.id) });
  if (session) {
    publishSession(session.id, "incident", incident);
    fireWebhooks(session.orgId, "incident.flagged", { incidentId: incident.id, attemptId, type });
  }
  publishAttempt(attemptId, "incident", incident);
  res.status(201).json(incident);
});

router.get("/sessions/:id/incidents", requireRole("admin", "author", "proctor"), (req, res) => {
  const incidents = db.filter("incidents", (i) => i.sessionId === req.params.id)
    .sort((a, b) => new Date(b.at) - new Date(a.at));
  res.json(incidents);
});

router.get("/attempts/:attemptId/incidents", (req, res) => {
  const attempt = db.find("attempts", (a) => a.id === req.params.attemptId);
  if (!attempt) return res.status(404).json({ error: "Attempt not found" });
  if (req.user.role === "candidate" && attempt.candidateId !== req.user.id)
    return res.status(403).json({ error: "Not your attempt" });
  const incidents = db.filter("incidents", (i) => i.attemptId === req.params.attemptId)
    .sort((a, b) => new Date(a.at) - new Date(b.at));
  res.json(incidents);
});

router.post("/incidents/:id/dispute", (req, res) => {
  const incident = db.find("incidents", (i) => i.id === req.params.id);
  if (!incident) return res.status(404).json({ error: "Incident not found" });
  if (req.user.role === "candidate" && incident.candidateId !== req.user.id)
    return res.status(403).json({ error: "Not your incident" });
  const updated = db.update("incidents", incident.id, {
    disputed: true,
    disputeNote: String(req.body?.note || "").slice(0, 1000)
  });
  db.insert("appeals", {
    incidentId: incident.id,
    candidateId: incident.candidateId,
    note: String(req.body?.note || "").slice(0, 2000),
    status: "open",
    createdAt: new Date().toISOString()
  });
  res.json(updated);
});

router.post("/attempts/:attemptId/intervene", requireRole("admin", "proctor"), (req, res) => {
  const attempt = db.find("attempts", (a) => a.id === req.params.attemptId);
  if (!attempt) return res.status(404).json({ error: "Attempt not found" });
  const action = req.body?.action || "warn";
  const message = req.body?.message || `Proctor action: ${action}`;
  if (action === "terminate") db.update("attempts", attempt.id, { status: "terminated", proctorMessage: message });
  else if (action === "pause") db.update("attempts", attempt.id, { status: "paused", proctorMessage: message });
  else db.update("attempts", attempt.id, { proctorMessage: message });
  const incident = db.insert("incidents", {
    attemptId: attempt.id, candidateId: attempt.candidateId, sessionId: attempt.sessionId,
    type: `proctor_${action}`, severity: action === "terminate" ? "high" : "medium",
    reason: `Proctor action: ${action}`, detail: `by ${req.user.name}`,
    at: new Date().toISOString(), disputed: false, disputeNote: "", status: "active"
  });
  audit(req.user.id, `proctor_${action}`, "attempt", attempt.id);
  publishAttempt(attempt.id, "proctor_action", { action, message, by: req.user.name });
  if (attempt.sessionId) publishSession(attempt.sessionId, "proctor_action", { attemptId: attempt.id, action, message });
  res.status(201).json(incident);
});

// Hybrid/live proctor review queue
router.get("/queue", requireRole("admin", "proctor"), (req, res) => {
  const queue = db.filter("proctorQueue", (q) => q.status === "queued")
    .map((q) => {
      const incident = db.find("incidents", (i) => i.id === q.incidentId);
      const attempt = db.find("attempts", (a) => a.id === q.attemptId);
      const candidate = attempt && db.find("users", (u) => u.id === attempt.candidateId);
      return { ...q, incident, candidate: candidate ? { name: candidate.name, email: candidate.email } : null };
    });
  res.json(queue);
});

router.post("/queue/:id/review", requireRole("admin", "proctor"), (req, res) => {
  const item = db.find("proctorQueue", (q) => q.id === req.params.id);
  if (!item) return res.status(404).json({ error: "Queue item not found" });
  const { decision, note } = req.body || {};
  db.update("proctorQueue", item.id, {
    status: "reviewed", decision, note,
    reviewedBy: req.user.id, reviewedAt: new Date().toISOString()
  });
  if (decision === "dismiss" && item.incidentId) {
    db.update("incidents", item.incidentId, { status: "dismissed", reviewStatus: "dismissed" });
    const attempt = db.find("attempts", (a) => a.id === item.attemptId);
    if (attempt) db.update("attempts", attempt.id, { integrityScore: computeIntegrityScore(attempt.id) });
  }
  res.json({ reviewed: true });
});

export default router;
