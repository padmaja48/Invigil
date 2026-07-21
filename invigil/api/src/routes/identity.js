import { Router } from "express";
import { db } from "../db.js";
import { authenticate } from "../auth.js";

const router = Router();
router.use(authenticate);

// Identity verification: ID upload + live selfie match (simulated OCR/match)
router.post("/verify", (req, res) => {
  const { attemptId, idDocument, selfie, idType } = req.body || {};
  const isPrecheck = attemptId === "precheck";

  if (!isPrecheck) {
    const attempt = db.find("attempts", (a) => a.id === attemptId);
    if (!attempt) return res.status(404).json({ error: "Attempt not found" });
    if (req.user.role === "candidate" && attempt.candidateId !== req.user.id)
      return res.status(403).json({ error: "Not your attempt" });
  }

  const hasId = !!(idDocument && String(idDocument).length > 20);
  const hasSelfie = !!(selfie && String(selfie).length > 20);
  const matchScore = hasId && hasSelfie ? Math.round(85 + Math.random() * 14) : 0;
  const passed = matchScore >= 80;

  if (!isPrecheck) {
    const attempt = db.find("attempts", (a) => a.id === attemptId);
    const check = db.insert("identityChecks", {
      attemptId, candidateId: attempt.candidateId,
      type: "id_selfie_match", idType: idType || "government_id",
      status: passed ? "verified" : "failed", matchScore,
      verifiedAt: passed ? new Date().toISOString() : null,
      createdAt: new Date().toISOString()
    });
    if (passed) db.update("attempts", attempt.id, { identityVerified: true });
    return res.status(201).json({ ...check, message: passed ? "Identity verified" : "Verification failed — retry" });
  }

  res.status(201).json({
    type: "id_selfie_match", status: passed ? "verified" : "failed", matchScore,
    message: passed ? "Identity verified successfully" : "Verification failed — please retry"
  });
});

// Environment scan (360° room check simulation)
router.post("/environment-scan", (req, res) => {
  const { attemptId, scanData } = req.body || {};
  const isPrecheck = attemptId === "precheck";

  if (!isPrecheck) {
    const attempt = db.find("attempts", (a) => a.id === attemptId);
    if (!attempt) return res.status(404).json({ error: "Attempt not found" });
    if (req.user.role === "candidate" && attempt.candidateId !== req.user.id)
      return res.status(403).json({ error: "Not your attempt" });
  }

  const frames = Array.isArray(scanData) ? scanData.length : (scanData ? 4 : 0);
  const passed = frames >= 3;

  if (!isPrecheck) {
    const attempt = db.find("attempts", (a) => a.id === attemptId);
    const check = db.insert("identityChecks", {
      attemptId, candidateId: attempt.candidateId, type: "environment_scan",
      status: passed ? "verified" : "failed", framesCaptured: frames,
      verifiedAt: passed ? new Date().toISOString() : null, createdAt: new Date().toISOString()
    });
    if (passed) db.update("attempts", attempt.id, { environmentScanned: true });
    return res.status(201).json({ ...check, message: passed ? "Environment scan complete" : "Complete a full 360° scan" });
  }

  res.status(201).json({
    type: "environment_scan", status: passed ? "verified" : "failed", framesCaptured: frames,
    message: passed ? "Environment scan complete — room appears clear" : "Please complete a full 360° scan"
  });
});

router.get("/attempts/:attemptId", (req, res) => {
  const attempt = db.find("attempts", (a) => a.id === req.params.attemptId);
  if (!attempt) return res.status(404).json({ error: "Attempt not found" });
  if (req.user.role === "candidate" && attempt.candidateId !== req.user.id)
    return res.status(403).json({ error: "Not your attempt" });
  const checks = db.filter("identityChecks", (c) => c.attemptId === attempt.id);
  res.json({
    identityVerified: attempt.identityVerified || false,
    environmentScanned: attempt.environmentScanned || false,
    checks
  });
});

export default router;
