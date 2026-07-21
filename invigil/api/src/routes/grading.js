import { Router } from "express";
import { db } from "../db.js";
import { authenticate, requireRole } from "../auth.js";
import { audit, computeIntegrityScore } from "../utils.js";

const router = Router();
router.use(authenticate);

// Manual grading queue
router.get("/queue", requireRole("admin", "author", "reviewer"), (req, res) => {
  const tasks = db.filter("gradingTasks", (t) => t.status === "pending").map((t) => {
    const result = db.find("results", (r) => r.id === t.resultId);
    const attempt = result && db.find("attempts", (a) => a.id === result.attemptId);
    const q = db.find("questions", (x) => x.id === t.questionId);
    const candidate = attempt && db.find("users", (u) => u.id === attempt.candidateId);
    return { ...t, question: q, candidate: candidate ? { name: candidate.name, email: candidate.email } : null };
  });
  res.json(tasks);
});

router.post("/tasks/:id/grade", requireRole("admin", "author", "reviewer"), (req, res) => {
  const task = db.find("gradingTasks", (t) => t.id === req.params.id);
  if (!task) return res.status(404).json({ error: "Grading task not found" });
  const { score, feedback, rubricScores } = req.body || {};
  const updated = db.update("gradingTasks", task.id, {
    score: Number(score) || 0,
    feedback: feedback || "",
    rubricScores: rubricScores || {},
    graderId: req.user.id,
    status: "graded",
    gradedAt: new Date().toISOString()
  });

  const result = db.find("results", (r) => r.id === task.resultId);
  if (result) {
    const allTasks = db.filter("gradingTasks", (t) => t.resultId === result.id);
    const pending = allTasks.filter((t) => t.status === "pending").length;
    const manualScore = allTasks.filter((t) => t.status === "graded").reduce((s, t) => s + (t.score || 0), 0);
    const newScore = (result.autoScore || 0) + manualScore;
    db.update("results", result.id, { score: newScore, manualScore, gradingStatus: pending ? "in_progress" : "complete" });
    if (!pending && result.status === "pending_review") {
      const session = db.find("sessions", (s) => s.id === result.sessionId);
      if (session?.releaseRule === "immediate") {
        db.update("results", result.id, { status: "published", publishedAt: new Date().toISOString() });
      }
    }
  }
  audit(req.user.id, "grade", "gradingTask", task.id, `score=${score}`);
  res.json(updated);
});

// AI-assisted grading stub (essay/code plagiarism check simulation)
router.post("/ai-assist", requireRole("admin", "author", "reviewer"), (req, res) => {
  const { answer, questionType } = req.body || {};
  const text = String(answer || "");
  const wordCount = text.split(/\s+/).filter(Boolean).length;
  const plagiarismScore = Math.max(0, 100 - Math.min(40, wordCount * 2 + Math.random() * 15));
  const suggestedScore = questionType === "coding"
    ? (text.includes("function") || text.includes("def ") ? 0.7 : 0.3)
    : Math.min(1, wordCount / 80);
  res.json({
    plagiarismRisk: plagiarismScore < 70 ? "high" : plagiarismScore < 85 ? "medium" : "low",
    plagiarismScore: Math.round(plagiarismScore),
    suggestedScorePct: Math.round(suggestedScore * 100),
    feedback: wordCount < 20 ? "Answer is very short — consider requesting elaboration." : "AI review complete. Human reviewer should confirm."
  });
});

// Rubrics
router.get("/rubrics/:examId", requireRole("admin", "author", "reviewer"), (req, res) => {
  res.json(db.filter("rubrics", (r) => r.examId === req.params.examId));
});

router.post("/rubrics", requireRole("admin", "author"), (req, res) => {
  const { examId, questionId, criteria } = req.body || {};
  const rubric = db.insert("rubrics", {
    examId, questionId,
    criteria: criteria || [{ name: "Clarity", maxPoints: 1 }, { name: "Accuracy", maxPoints: 2 }],
    createdAt: new Date().toISOString()
  });
  res.status(201).json(rubric);
});

// Score normalization / moderation
router.post("/normalize/:sessionId", requireRole("admin", "author"), (req, res) => {
  const results = db.filter("results", (r) => r.sessionId === req.params.sessionId && r.score != null);
  if (!results.length) return res.json({ normalized: 0 });
  const scores = results.map((r) => r.score);
  const mean = scores.reduce((a, b) => a + b, 0) / scores.length;
  const std = Math.sqrt(scores.reduce((s, x) => s + (x - mean) ** 2, 0) / scores.length) || 1;
  const targetMean = req.body?.targetMean ?? mean;
  const targetStd = req.body?.targetStd ?? std;
  let normalized = 0;
  for (const r of results) {
    const z = (r.score - mean) / std;
    const newScore = Math.max(0, Math.round(targetMean + z * targetStd));
    db.update("results", r.id, { score: newScore, normalized: true, originalScore: r.score });
    normalized++;
  }
  audit(req.user.id, "normalize", "session", req.params.sessionId);
  res.json({ normalized, mean: Math.round(mean), std: Math.round(std * 10) / 10 });
});

export default router;
