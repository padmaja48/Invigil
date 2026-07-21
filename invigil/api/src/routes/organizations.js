import { Router } from "express";
import { db } from "../db.js";
import { authenticate, requireRole } from "../auth.js";
import { audit } from "../utils.js";

const router = Router();
router.use(authenticate);

router.get("/", requireRole("admin"), (req, res) => {
  res.json(db.all("organizations"));
});

router.get("/current", (req, res) => {
  const org = db.find("organizations", (o) => o.id === req.user.orgId) || db.all("organizations")[0];
  res.json(org || null);
});

router.post("/", requireRole("admin"), (req, res) => {
  const { name, slug, plan, retentionDays, whiteLabel } = req.body || {};
  if (!name) return res.status(400).json({ error: "Organization name is required" });
  const org = db.insert("organizations", {
    name,
    slug: slug || name.toLowerCase().replace(/\s+/g, "-"),
    plan: plan || "enterprise",
    retentionDays: Number(retentionDays) || 90,
    whiteLabel: whiteLabel || { logoUrl: "", primaryColor: "#0E9F8E", brandName: name },
    createdAt: new Date().toISOString()
  });
  audit(req.user.id, "create", "organization", org.id, name);
  res.status(201).json(org);
});

router.patch("/:id", requireRole("admin"), (req, res) => {
  const org = db.update("organizations", req.params.id, req.body || {});
  if (!org) return res.status(404).json({ error: "Organization not found" });
  audit(req.user.id, "update", "organization", org.id);
  res.json(org);
});

router.get("/:id/users", requireRole("admin"), (req, res) => {
  const users = db.filter("users", (u) => u.orgId === req.params.id)
    .map(({ passwordHash, ...u }) => u);
  res.json(users);
});

export default router;
