import { Router } from "express";
import { db } from "../db.js";
import { authenticate, requireRole } from "../auth.js";
import { hashPassword } from "../auth.js";
import { audit, fireWebhooks } from "../utils.js";

const router = Router();
router.use(authenticate);

// Webhooks
router.get("/webhooks", requireRole("admin"), (req, res) => {
  const orgId = req.user.orgId;
  res.json(db.filter("webhooks", (w) => !orgId || w.orgId === orgId));
});

router.post("/webhooks", requireRole("admin"), (req, res) => {
  const { url, events, secret } = req.body || {};
  if (!url) return res.status(400).json({ error: "Webhook URL is required" });
  const hook = db.insert("webhooks", {
    orgId: req.user.orgId || null,
    url,
    events: events || ["exam.submitted", "result.published", "incident.flagged"],
    secret: secret || crypto.randomUUID(),
    active: true,
    createdAt: new Date().toISOString()
  });
  audit(req.user.id, "create", "webhook", hook.id);
  res.status(201).json(hook);
});

router.get("/webhooks/deliveries", requireRole("admin"), (req, res) => {
  res.json(db.all("webhookDeliveries").slice(-50).reverse());
});

// SSO stub (SAML/OIDC config storage)
router.get("/sso", requireRole("admin"), (req, res) => {
  const orgId = req.user.orgId;
  const sso = db.find("integrations", (i) => i.type === "sso" && (!orgId || i.orgId === orgId));
  res.json(sso || { configured: false });
});

router.post("/sso", requireRole("admin"), (req, res) => {
  const { provider, clientId, issuer, enabled } = req.body || {};
  const existing = db.find("integrations", (i) => i.type === "sso" && i.orgId === req.user.orgId);
  if (existing) {
    const updated = db.update("integrations", existing.id, {
      config: { provider, clientId, issuer, enabled: !!enabled },
      active: !!enabled
    });
    return res.json(updated);
  }
  const integration = db.insert("integrations", {
    orgId: req.user.orgId || null,
    type: "sso",
    config: { provider: provider || "oidc", clientId, issuer, enabled: !!enabled },
    active: !!enabled,
    createdAt: new Date().toISOString()
  });
  res.status(201).json(integration);
});

// LMS/HRMS sync stub
router.post("/sync/candidates", requireRole("admin", "author"), (req, res) => {
  const { source, sessionId, candidates } = req.body || {};
  const session = db.find("sessions", (s) => s.id === sessionId);
  if (!session) return res.status(404).json({ error: "Session not found" });
  const list = Array.isArray(candidates) ? candidates : [];
  let synced = 0;
  for (const entry of list) {
    const email = String(entry.email || "").toLowerCase().trim();
    if (!email) continue;
    let user = db.find("users", (u) => u.email === email);
    if (!user) {
      user = db.insert("users", {
        name: entry.name || email.split("@")[0],
        email, role: "candidate",
        orgId: req.user.orgId || null,
        passwordHash: hashPassword("exam1234")
      });
    }
    const dup = db.find("enrollments", (en) => en.sessionId === session.id && en.candidateId === user.id);
    if (!dup) {
      db.insert("enrollments", { sessionId: session.id, candidateId: user.id, status: "assigned" });
      synced++;
    }
  }
  fireWebhooks(req.user.orgId, "candidates.synced", { sessionId, synced, source });
  res.json({ synced, source: source || "api" });
});

// Public API key info
router.get("/api-info", requireRole("admin"), (req, res) => {
  res.json({
    version: "v1",
    baseUrl: "/api",
    webhooks: ["/integrations/webhooks"],
    events: ["exam.submitted", "result.published", "incident.flagged", "candidates.synced", "session.live"]
  });
});

export default router;
