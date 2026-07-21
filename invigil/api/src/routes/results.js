import { Router } from "express";
import { db } from "../db.js";
import { authenticate, requireRole } from "../auth.js";
import { percentile, fireWebhooks, sessionConcurrency } from "../utils.js";

const router = Router();
router.use(authenticate);

router.get("/mine", (req, res) => {
  const rows = db.filter("results", (r) => r.candidateId === req.user.id).map((r) => {
    const s = db.find("sessions", (x) => x.id === r.sessionId);
    const exam = s && db.find("exams", (e) => e.id === s.examId);
    const attempt = db.find("attempts", (a) => a.id === r.attemptId);
    return {
      id: r.id, examTitle: exam?.title || "",
      status: r.status,
      score: r.status === "published" ? r.score : null,
      max: r.max, percentile: r.percentile,
      integrityScore: attempt?.integrityScore ?? null,
      attemptId: r.attemptId
    };
  });
  res.json(rows);
});

router.get("/sessions/:id", requireRole("admin", "author", "proctor", "reviewer"), (req, res) => {
  const rows = db.filter("results", (r) => r.sessionId === req.params.id).map((r) => {
    const c = db.find("users", (u) => u.id === r.candidateId);
    const attempt = db.find("attempts", (a) => a.id === r.attemptId);
    const flags = db.filter("incidents", (i) => i.attemptId === r.attemptId && i.status !== "dismissed").length;
    return {
      id: r.id, candidate: c ? { name: c.name, email: c.email } : null,
      score: r.score, max: r.max, status: r.status, percentile: r.percentile,
      integrityScore: attempt?.integrityScore ?? null, flags,
      gradingStatus: r.gradingStatus, attemptId: r.attemptId
    };
  });
  res.json(rows);
});

router.post("/:id/publish", requireRole("admin", "author"), (req, res) => {
  const r = db.update("results", req.params.id, { status: "published", publishedAt: new Date().toISOString() });
  if (!r) return res.status(404).json({ error: "Result not found" });
  const session = db.find("sessions", (s) => s.id === r.sessionId);
  fireWebhooks(session?.orgId, "result.published", { resultId: r.id, candidateId: r.candidateId });
  res.json(r);
});

router.post("/sessions/:id/publish-all", requireRole("admin", "author"), (req, res) => {
  const rows = db.filter("results", (r) => r.sessionId === req.params.id && r.status !== "published");
  rows.forEach((r) => db.update("results", r.id, { status: "published", publishedAt: new Date().toISOString() }));
  res.json({ published: rows.length });
});

// Export CSV
router.get("/sessions/:id/export", requireRole("admin", "author"), (req, res) => {
  const rows = db.filter("results", (r) => r.sessionId === req.params.id);
  const csv = ["candidate,email,score,max,percentile,integrity,status,flags"].concat(
    rows.map((r) => {
      const c = db.find("users", (u) => u.id === r.candidateId);
      const attempt = db.find("attempts", (a) => a.id === r.attemptId);
      const flags = db.filter("incidents", (i) => i.attemptId === r.attemptId).length;
      return `"${c?.name || ""}","${c?.email || ""}",${r.score},${r.max},${r.percentile || ""},${attempt?.integrityScore || ""},${r.status},${flags}`;
    })
  ).join("\n");
  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", `attachment; filename="results-${req.params.id}.csv"`);
  res.send(csv);
});

// Analytics
router.get("/analytics/overview", requireRole("admin", "author", "proctor", "reviewer"), (req, res) => {
  const conc = sessionConcurrency();
  res.json({
    exams: db.all("exams").length,
    sessions: db.all("sessions").length,
    liveSessions: db.filter("sessions", (s) => s.status === "live").length,
    candidates: db.filter("users", (u) => u.role === "candidate").length,
    attemptsInProgress: db.filter("attempts", (a) => a.status === "in_progress").length,
    openFlags: db.filter("incidents", (i) => i.severity === "high" && i.status !== "dismissed" && !i.disputed).length,
    gradingQueue: db.filter("gradingTasks", (t) => t.status === "pending").length,
    proctorQueue: db.filter("proctorQueue", (q) => q.status === "queued").length,
    appealsOpen: db.filter("appeals", (a) => a.status === "open").length,
    concurrency: conc
  });
});

router.get("/analytics/exams/:id/items", requireRole("admin", "author"), (req, res) => {
  const questions = db.filter("questions", (q) => q.examId === req.params.id);
  const sessions = db.filter("sessions", (s) => s.examId === req.params.id).map((s) => s.id);
  const attempts = db.filter("attempts", (a) => sessions.includes(a.sessionId) && a.status === "submitted");
  const items = questions.map((q) => {
    let attempted = 0, correct = 0;
    for (const a of attempts) {
      const ans = a.answers[q.id];
      if (ans === undefined) continue;
      attempted++;
      if (q.type === "mcq" && Number(ans) === Number(q.correct)) correct++;
      if (q.type === "multi" && Array.isArray(ans) && Array.isArray(q.correct)
          && [...ans].sort().join() === [...q.correct].sort().join()) correct++;
    }
    const pCorrect = attempted ? correct / attempted : null;
    return {
      id: q.id, prompt: q.prompt, skill: q.skill, topic: q.topic, type: q.type,
      attempted, correct, pCorrect,
      difficultyLabel: pCorrect === null ? "no data" : pCorrect > 0.8 ? "easy" : pCorrect < 0.4 ? "hard" : "moderate"
    };
  });
  res.json({ attempts: attempts.length, items });
});

router.get("/analytics/sessions/:id/integrity", requireRole("admin", "author", "proctor"), (req, res) => {
  const incidents = db.filter("incidents", (i) => i.sessionId === req.params.id);
  const byType = {}, bySeverity = { low: 0, medium: 0, high: 0 };
  for (const i of incidents) {
    byType[i.type] = (byType[i.type] || 0) + 1;
    if (bySeverity[i.severity] !== undefined) bySeverity[i.severity]++;
  }
  const attempts = db.filter("attempts", (a) => a.sessionId === req.params.id);
  const flaggedAttempts = new Set(incidents.map((i) => i.attemptId)).size;
  res.json({
    totalIncidents: incidents.length, byType, bySeverity,
    attempts: attempts.length, flaggedAttempts,
    disputed: incidents.filter((i) => i.disputed).length,
    dismissed: incidents.filter((i) => i.status === "dismissed").length
  });
});

router.get("/analytics/sessions/:id/scores", requireRole("admin", "author"), (req, res) => {
  const results = db.filter("results", (r) => r.sessionId === req.params.id && r.score != null);
  const scores = results.map((r) => r.score);
  const max = results[0]?.max || 0;
  const mean = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : 0;
  const sorted = [...scores].sort((a, b) => a - b);
  const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;

  for (const r of results) {
    const pct = percentile(scores, r.score);
    db.update("results", r.id, { percentile: pct });
  }

  const distribution = {};
  for (const s of scores) {
    const bucket = Math.floor((s / (max || 1)) * 10) * 10;
    distribution[`${bucket}%`] = (distribution[`${bucket}%`] || 0) + 1;
  }

  res.json({ count: scores.length, mean: Math.round(mean * 10) / 10, median, max, distribution });
});

router.get("/analytics/realtime/:sessionId", requireRole("admin", "author", "proctor"), (req, res) => {
  const session = db.find("sessions", (s) => s.id === req.params.sessionId);
  if (!session) return res.status(404).json({ error: "Session not found" });
  const attempts = db.filter("attempts", (a) => a.sessionId === session.id);
  res.json({
    sessionId: session.id,
    status: session.status,
    inProgress: attempts.filter((a) => a.status === "in_progress").length,
    submitted: attempts.filter((a) => a.status === "submitted").length,
    terminated: attempts.filter((a) => a.status === "terminated").length,
    concurrentLimit: session.concurrentLimit || session.capacity,
    recentIncidents: db.filter("incidents", (i) => i.sessionId === session.id)
      .sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 10)
  });
});

export default router;
