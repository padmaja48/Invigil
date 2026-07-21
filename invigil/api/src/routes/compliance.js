import { Router } from "express";
import { db } from "../db.js";
import { authenticate, requireRole } from "../auth.js";
import { audit, computeIntegrityScore } from "../utils.js";

const router = Router();
router.use(authenticate);

// Audit trail
router.get("/audit", requireRole("admin", "proctor", "author"), (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 100, 500);
  const logs = db.all("auditLogs")
    .sort((a, b) => new Date(b.at) - new Date(a.at))
    .slice(0, limit)
    .map((l) => {
      const actor = db.find("users", (u) => u.id === l.actorId);
      return { ...l, actor: actor ? { name: actor.name, role: actor.role } : null };
    });
  res.json(logs);
});

// Appeals workflow (beyond simple dispute)
router.get("/appeals", requireRole("admin", "proctor", "reviewer"), (req, res) => {
  const appeals = db.all("appeals").map((a) => {
    const incident = db.find("incidents", (i) => i.id === a.incidentId);
    const candidate = incident && db.find("users", (u) => u.id === incident.candidateId);
    return { ...a, incident, candidate: candidate ? { name: candidate.name, email: candidate.email } : null };
  });
  res.json(appeals);
});

router.post("/appeals", (req, res) => {
  const { incidentId, note } = req.body || {};
  const incident = db.find("incidents", (i) => i.id === incidentId);
  if (!incident) return res.status(404).json({ error: "Incident not found" });
  if (req.user.role === "candidate" && incident.candidateId !== req.user.id)
    return res.status(403).json({ error: "Not your incident" });
  db.update("incidents", incident.id, { disputed: true, disputeNote: String(note || "").slice(0, 1000) });
  const appeal = db.insert("appeals", {
    incidentId,
    candidateId: incident.candidateId,
    note: String(note || "").slice(0, 2000),
    status: "open",
    resolution: "",
    createdAt: new Date().toISOString()
  });
  audit(req.user.id, "appeal", "incident", incidentId);
  res.status(201).json(appeal);
});

router.post("/appeals/:id/resolve", requireRole("admin", "proctor", "reviewer"), (req, res) => {
  const appeal = db.find("appeals", (a) => a.id === req.params.id);
  if (!appeal) return res.status(404).json({ error: "Appeal not found" });
  const { status, resolution } = req.body || {};
  const updated = db.update("appeals", appeal.id, {
    status: status || "resolved",
    resolution: resolution || "",
    resolvedBy: req.user.id,
    resolvedAt: new Date().toISOString()
  });
  if (status === "upheld" || status === "dismissed_flag") {
    const incident = db.find("incidents", (i) => i.id === appeal.incidentId);
    if (incident) {
      db.update("incidents", incident.id, { status: status === "dismissed_flag" ? "dismissed" : incident.status });
      if (status === "dismissed_flag") {
        const attempt = db.find("attempts", (a) => a.id === incident.attemptId);
        if (attempt) {
          db.update("attempts", attempt.id, { integrityScore: computeIntegrityScore(attempt.id) });
        }
      }
    }
  }
  audit(req.user.id, "resolve_appeal", "appeal", appeal.id, status);
  res.json(updated);
});

// Data retention / GDPR purge stub
router.post("/retention/purge", requireRole("admin"), (req, res) => {
  const org = db.find("organizations", (o) => o.id === req.user.orgId) || db.all("organizations")[0];
  const days = org?.retentionDays || 90;
  const cutoff = new Date(Date.now() - days * 86400000).toISOString();
  let purged = 0;
  const data = db.data;
  for (const i of [...data.incidents]) {
    if (i.at < cutoff && i.evidence) {
      i.evidence = null;
      i.evidencePurgedAt = new Date().toISOString();
      purged++;
    }
  }
  db.save();
  audit(req.user.id, "purge", "retention", org?.id, `${purged} evidence records`);
  res.json({ purged, retentionDays: days, cutoff });
});

// Incident report export
router.get("/reports/sessions/:id", requireRole("admin", "proctor", "author"), (req, res) => {
  const session = db.find("sessions", (s) => s.id === req.params.id);
  if (!session) return res.status(404).json({ error: "Session not found" });
  const incidents = db.filter("incidents", (i) => i.sessionId === session.id);
  const attempts = db.filter("attempts", (a) => a.sessionId === session.id);
  const report = {
    session: { id: session.id, title: session.title },
    generatedAt: new Date().toISOString(),
    summary: {
      totalAttempts: attempts.length,
      flaggedAttempts: new Set(incidents.map((i) => i.attemptId)).size,
      totalIncidents: incidents.length,
      disputed: incidents.filter((i) => i.disputed).length
    },
    incidents: incidents.map((i) => {
      const c = db.find("users", (u) => u.id === i.candidateId);
      return { ...i, candidate: c?.name, hasEvidence: !!i.evidence };
    })
  };
  res.json(report);
});

export default router;
