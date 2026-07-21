import { Router } from "express";
import { db } from "../db.js";
import { authenticate } from "../auth.js";
import {
  shuffle, gradeObjective, computeIntegrityScore, admitAttempt, applyAccommodations,
  stripCorrectAnswers, notify, fireWebhooks, maxAttemptsForPolicy
} from "../utils.js";
import { publishSession, publishAttempt, publishUser } from "../realtime.js";

const router = Router();
router.use(authenticate);

const ACTIVE = ["in_progress", "paused"];

function prepareQuestions(exam) {
  let questions = db.filter("questions", (q) => q.examId === exam.id);
  if (exam.settings?.shuffleQuestions) questions = shuffle(questions);
  const optionMaps = {};
  const prepared = questions.map((q) => {
    const stripped = stripCorrectAnswers(q);
    if (exam.settings?.shuffleOptions && q.options?.length) {
      const indexed = q.options.map((o, i) => ({ o, i }));
      const shuffled = shuffle(indexed);
      stripped.options = shuffled.map((x) => x.o);
      optionMaps[q.id] = shuffled.map((x) => x.i);
    }
    return stripped;
  });
  return { questions: prepared, optionMaps };
}

function assertAttemptWritable(attempt) {
  if (attempt.status === "submitted") return "Exam already submitted";
  if (attempt.status === "terminated") return "Your attempt was terminated";
  if (attempt.status === "paused") return "Exam is paused by proctor";
  if (attempt.endsAt && new Date() > new Date(attempt.endsAt)) return "Time has expired";
  return null;
}

router.get("/my-sessions", (req, res) => {
  const mine = db.filter("enrollments", (en) => en.candidateId === req.user.id);
  const out = mine.map((en) => {
    const s = db.find("sessions", (x) => x.id === en.sessionId);
    const exam = s && db.find("exams", (e) => e.id === s.examId);
    const attempts = db.filter("attempts", (a) => a.sessionId === en.sessionId && a.candidateId === req.user.id && !a.isPractice);
    const attempt = attempts.sort((a, b) => new Date(b.startedAt) - new Date(a.startedAt))[0];
    return {
      enrollmentId: en.id, status: en.status, session: s,
      exam: exam ? {
        id: exam.id, title: exam.title, durationMins: exam.durationMins,
        proctoringLevel: exam.proctoringLevel, proctorMode: exam.proctorMode,
        rulebook: exam.rulebook, description: exam.description,
        isPractice: exam.isPractice, settings: exam.settings
      } : null,
      attempt: attempt ? { id: attempt.id, status: attempt.status, autoScore: attempt.autoScore } : null,
      reattemptsUsed: attempts.filter((a) => a.status === "submitted").length,
      reattemptPolicy: s?.reattemptPolicy
    };
  });
  res.json(out);
});

router.get("/:attemptId/status", (req, res) => {
  const attempt = db.find("attempts", (a) => a.id === req.params.attemptId);
  if (!attempt) return res.status(404).json({ error: "Attempt not found" });
  if (req.user.role === "candidate" && attempt.candidateId !== req.user.id)
    return res.status(403).json({ error: "Not your attempt" });
  res.json({
    id: attempt.id, status: attempt.status, endsAt: attempt.endsAt,
    integrityScore: attempt.integrityScore,
    proctorMessage: attempt.proctorMessage || null,
    serverTime: new Date().toISOString()
  });
});

router.post("/practice/:examId/start", (req, res) => {
  const exam = db.find("exams", (e) => e.id === req.params.examId);
  if (!exam) return res.status(404).json({ error: "Exam not found" });
  const durationMins = exam.durationMins;
  const endsAt = new Date(Date.now() + durationMins * 60000).toISOString();
  const { questions, optionMaps } = prepareQuestions(exam);
  const attempt = db.insert("attempts", {
    sessionId: null, examId: exam.id, candidateId: req.user.id,
    answers: {}, startedAt: new Date().toISOString(), endsAt, submittedAt: null,
    autoScore: null, integrityScore: 100, status: "in_progress", isPractice: true,
    optionMaps, currentSection: 0
  });
  res.json({
    attemptId: attempt.id, isPractice: true, endsAt,
    durationMins, examTitle: exam.title + " (Practice)",
    questions, savedAnswers: {}, rulebook: exam.rulebook, proctoringLevel: "low",
    sections: exam.sections || []
  });
});

router.post("/sessions/:id/start", (req, res) => {
  const session = db.find("sessions", (s) => s.id === req.params.id);
  if (!session) return res.status(404).json({ error: "Session not found" });
  const en = db.find("enrollments", (e) => e.sessionId === session.id && e.candidateId === req.user.id);
  if (!en) return res.status(403).json({ error: "You are not enrolled in this session" });

  const exam = db.find("exams", (e) => e.id === session.examId);
  if (exam?.isPractice) return res.status(400).json({ error: "Use practice endpoint for mock tests" });

  const precheck = req.body?.precheck || {};
  if (exam.settings?.requireIdentity && !precheck.identityVerified)
    return res.status(400).json({ error: "Complete identity verification before starting" });
  if (exam.settings?.requireEnvironmentScan && !precheck.environmentScanned)
    return res.status(400).json({ error: "Complete environment scan before starting" });

  const policy = session.reattemptPolicy || "none";
  const prior = db.filter("attempts", (a) => a.sessionId === session.id && a.candidateId === req.user.id && !a.isPractice);
  const submittedCount = prior.filter((a) => a.status === "submitted").length;
  if (submittedCount >= maxAttemptsForPolicy(policy))
    return res.status(409).json({ error: "Reattempt limit reached for this session" });

  let attempt = prior.find((a) => ACTIVE.includes(a.status));
  if (attempt?.status === "terminated")
    return res.status(409).json({ error: "Your attempt was terminated" });

  const admission = admitAttempt(session.id);
  if (!attempt && !admission.admitted)
    return res.status(503).json({ error: admission.reason, waitlist: admission.waitlist });

  const durationMins = applyAccommodations(exam.durationMins, req.user.id);
  const { questions, optionMaps } = prepareQuestions(exam);

  if (!attempt) {
    const endsAt = new Date(Date.now() + durationMins * 60000).toISOString();
    attempt = db.insert("attempts", {
      sessionId: session.id, examId: session.examId, candidateId: req.user.id,
      answers: {}, startedAt: new Date().toISOString(), endsAt, submittedAt: null,
      autoScore: null, integrityScore: 100, status: "in_progress",
      identityVerified: !!precheck.identityVerified,
      environmentScanned: !!precheck.environmentScanned,
      optionMaps, currentSection: 0, offlineQueue: [], proctorMessage: null
    });
    db.update("enrollments", en.id, { status: "in_progress" });
    if (session.status === "scheduled") db.update("sessions", session.id, { status: "live" });
    publishSession(session.id, "attempt_started", { attemptId: attempt.id, candidateId: req.user.id });
  } else if (!attempt.endsAt) {
    const endsAt = new Date(Date.now() + durationMins * 60000).toISOString();
    db.update("attempts", attempt.id, { endsAt, optionMaps: attempt.optionMaps || optionMaps });
    attempt.endsAt = endsAt;
  }

  const acc = db.find("accommodations", (a) => a.candidateId === req.user.id);
  res.json({
    attemptId: attempt.id,
    startedAt: attempt.startedAt,
    endsAt: attempt.endsAt,
    durationMins,
    accommodations: acc || null,
    rulebook: exam.rulebook,
    proctoringLevel: exam.proctoringLevel,
    proctorMode: session.proctorMode || exam.proctorMode || "ai",
    examTitle: exam.title,
    settings: exam.settings,
    sections: exam.sections || [],
    savedAnswers: attempt.answers,
    questions,
    currentSection: attempt.currentSection || 0
  });
});

router.patch("/:attemptId/answers", (req, res) => {
  const attempt = db.find("attempts", (a) => a.id === req.params.attemptId);
  if (!attempt || attempt.candidateId !== req.user.id)
    return res.status(404).json({ error: "Attempt not found" });
  const block = assertAttemptWritable(attempt);
  if (block) return res.status(409).json({ error: block });

  attempt.answers = { ...attempt.answers, ...(req.body?.answers || {}) };
  if (req.body?.currentSection != null) attempt.currentSection = req.body.currentSection;
  attempt.lastSavedAt = new Date().toISOString();
  db.save();
  res.json({ ok: true, savedAt: attempt.lastSavedAt, endsAt: attempt.endsAt });
});

router.post("/:attemptId/resume", (req, res) => {
  const attempt = db.find("attempts", (a) => a.id === req.params.attemptId);
  if (!attempt || attempt.candidateId !== req.user.id)
    return res.status(404).json({ error: "Attempt not found" });
  if (attempt.status !== "paused") return res.status(409).json({ error: "Exam is not paused" });
  db.update("attempts", attempt.id, { status: "in_progress", proctorMessage: null });
  publishAttempt(attempt.id, "proctor_action", { action: "resume" });
  res.json({ resumed: true });
});

router.post("/:attemptId/sync", (req, res) => {
  const attempt = db.find("attempts", (a) => a.id === req.params.attemptId);
  if (!attempt || attempt.candidateId !== req.user.id)
    return res.status(404).json({ error: "Attempt not found" });
  const queue = Array.isArray(req.body?.queue) ? req.body.queue : [];
  for (const item of queue) {
    if (item.answers) attempt.answers = { ...attempt.answers, ...item.answers };
    if (item.incidents) {
      for (const inc of item.incidents) {
        if (!db.find("incidents", (i) => i.clientId === inc.clientId)) {
          db.insert("incidents", { ...inc, attemptId: attempt.id, syncedAt: new Date().toISOString() });
        }
      }
    }
  }
  attempt.offlineQueue = [];
  db.save();
  res.json({ synced: queue.length, savedAt: new Date().toISOString() });
});

router.post("/:attemptId/submit", (req, res) => {
  const attempt = db.find("attempts", (a) => a.id === req.params.attemptId);
  if (!attempt || attempt.candidateId !== req.user.id)
    return res.status(404).json({ error: "Attempt not found" });
  if (attempt.status === "submitted") return res.status(409).json({ error: "Already submitted" });
  if (attempt.status === "terminated") return res.status(409).json({ error: "Attempt was terminated" });

  const exam = db.find("exams", (e) => e.id === (attempt.examId || db.find("sessions", (s) => s.id === attempt.sessionId)?.examId));
  const session = attempt.sessionId ? db.find("sessions", (s) => s.id === attempt.sessionId) : null;
  const questions = db.filter("questions", (q) => q.examId === exam.id);
  const negativeMarking = exam.settings?.negativeMarking || 0;
  const maps = attempt.optionMaps || {};

  let auto = 0, max = 0, needsManual = false;
  const gradingTasks = [];
  for (const q of questions) {
    max += q.points;
    const ans = attempt.answers[q.id];
    if (["subjective", "coding", "video_response", "file_upload"].includes(q.type)) {
      needsManual = true;
      continue;
    }
    const g = gradeObjective(q, ans, negativeMarking, maps[q.id]);
    auto += Math.max(0, g.earned);
  }

  const integrityScore = computeIntegrityScore(attempt.id);
  db.update("attempts", attempt.id, {
    submittedAt: new Date().toISOString(),
    autoScore: auto, status: "submitted", integrityScore
  });

  if (session) {
    const en = db.find("enrollments", (e) => e.sessionId === session.id && e.candidateId === req.user.id);
    if (en) db.update("enrollments", en.id, { status: "submitted" });
    publishSession(session.id, "attempt_submitted", { attemptId: attempt.id, candidateId: req.user.id, score: auto });
  }

  if (attempt.isPractice) {
    return res.json({ submitted: true, isPractice: true, provisionalScore: auto, max, integrityScore, flags: 0 });
  }

  const status = needsManual || session?.releaseRule === "reviewed" ? "pending_review" : "published";
  const result = db.insert("results", {
    attemptId: attempt.id, candidateId: req.user.id, sessionId: session?.id,
    score: auto, autoScore: auto, max, status,
    gradingStatus: needsManual ? "pending" : "complete",
    publishedAt: status === "published" ? new Date().toISOString() : null
  });

  if (needsManual) {
    for (const q of questions.filter((x) => ["subjective", "coding", "video_response", "file_upload"].includes(x.type))) {
      gradingTasks.push(db.insert("gradingTasks", {
        resultId: result.id, questionId: q.id, status: "pending", score: null, feedback: ""
      }).id);
      publishUser(req.user.id, "grading_pending", { resultId: result.id });
    }
  }

  const incidents = db.filter("incidents", (i) => i.attemptId === attempt.id);
  fireWebhooks(session?.orgId, "exam.submitted", { attemptId: attempt.id, sessionId: session?.id, score: auto });
  notify(req.user.id, "submitted", `Exam submitted. ${status === "published" ? "Result available." : "Pending review."}`, { resultId: result.id });

  res.json({
    submitted: true, provisionalScore: needsManual ? null : auto, max, integrityScore,
    flags: incidents.length, resultStatus: result.status, gradingTasks: gradingTasks.length
  });
});

export default router;
