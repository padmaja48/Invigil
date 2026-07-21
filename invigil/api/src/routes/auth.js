import { Router } from "express";
import { db } from "../db.js";
import { verifyPassword, signToken, authenticate } from "../auth.js";

const router = Router();

router.post("/login", (req, res) => {
  const { email, password } = req.body || {};
  const user = db.find("users", (u) => u.email === String(email || "").toLowerCase());
  if (!user || !verifyPassword(password || "", user.passwordHash))
    return res.status(401).json({ error: "Email or password is incorrect" });
  const token = signToken({ sub: user.id, role: user.role, orgId: user.orgId });
  const acc = db.find("accommodations", (a) => a.candidateId === user.id);
  res.json({
    token,
    user: {
      id: user.id, name: user.name, email: user.email, role: user.role,
      orgId: user.orgId || null, accommodations: acc || null
    }
  });
});

router.get("/me", authenticate, (req, res) => {
  const acc = db.find("accommodations", (a) => a.candidateId === req.user.id);
  res.json({ user: { ...req.user, accommodations: acc || null } });
});

export default router;
