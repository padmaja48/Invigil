import { Router } from "express";
import { db } from "../db.js";
import { authenticate, requireRole } from "../auth.js";
import { PROCTORING_LEVELS, LANGUAGES } from "../constants.js";
import { audit } from "../utils.js";

const router = Router();
router.use(authenticate);

router.get("/", (req, res) => {
  res.json(db.all("exams").map((e) => ({
    ...e,
    questionCount: db.filter("questions", (q) => q.examId === e.id).length,
    sectionCount: (e.sections || []).length
  })));
});

router.get("/:id", (req, res) => {
  const exam = db.find("exams", (e) => e.id === req.params.id);
  if (!exam) return res.status(404).json({ error: "Exam not found" });
  const questions = db.filter("questions", (q) => q.examId === exam.id);
  res.json({ ...exam, questions });
});

router.post("/", requireRole("admin", "author"), (req, res) => {
  const { title, description, durationMins, proctoringLevel, rulebook, settings, sections, languages, isPractice, proctorMode } = req.body || {};
  if (!title) return res.status(400).json({ error: "Title is required" });
  const exam = db.insert("exams", {
    orgId: req.user.orgId || null,
    title,
    description: description || "",
    durationMins: Number(durationMins) || 60,
    proctoringLevel: PROCTORING_LEVELS.includes(proctoringLevel) ? proctoringLevel : "medium",
    proctorMode: proctorMode || "ai",
    rulebook: rulebook || { calculator: false, openBook: false, lockdown: true, breaks: 0 },
    settings: {
      shuffleQuestions: settings?.shuffleQuestions ?? true,
      shuffleOptions: settings?.shuffleOptions ?? true,
      negativeMarking: settings?.negativeMarking ?? 0,
      adaptiveDifficulty: settings?.adaptiveDifficulty ?? false,
      requireIdentity: settings?.requireIdentity ?? false,
      requireEnvironmentScan: settings?.requireEnvironmentScan ?? false,
      ...settings
    },
    sections: sections || [],
    languages: languages || ["en"],
    isPractice: !!isPractice,
    createdBy: req.user.id,
    createdAt: new Date().toISOString()
  });
  audit(req.user.id, "create", "exam", exam.id, title);
  res.status(201).json(exam);
});

router.patch("/:id", requireRole("admin", "author"), (req, res) => {
  const exam = db.update("exams", req.params.id, req.body || {});
  if (!exam) return res.status(404).json({ error: "Exam not found" });
  res.json(exam);
});

// Sections
router.post("/:id/sections", requireRole("admin", "author"), (req, res) => {
  const exam = db.find("exams", (e) => e.id === req.params.id);
  if (!exam) return res.status(404).json({ error: "Exam not found" });
  const { title, durationMins, order, negativeMarking, shuffleQuestions } = req.body || {};
  const section = {
    id: crypto.randomUUID(),
    title: title || `Section ${(exam.sections || []).length + 1}`,
    durationMins: Number(durationMins) || 15,
    order: order ?? (exam.sections || []).length,
    negativeMarking: negativeMarking ?? exam.settings?.negativeMarking ?? 0,
    shuffleQuestions: shuffleQuestions ?? true
  };
  exam.sections = [...(exam.sections || []), section];
  db.save();
  res.status(201).json(section);
});

// Questions
router.post("/:id/questions", requireRole("admin", "author"), (req, res) => {
  const exam = db.find("exams", (e) => e.id === req.params.id);
  if (!exam) return res.status(404).json({ error: "Exam not found" });
  const { type, prompt, options, correct, points, skill, topic, difficulty, language, tags, sectionId, codeTemplate, maxFileSizeSec } = req.body || {};
  if (!prompt) return res.status(400).json({ error: "Question prompt is required" });
  const question = db.insert("questions", {
    examId: exam.id,
    sectionId: sectionId || null,
    type: type || "mcq",
    prompt,
    options: options || [],
    correct: correct ?? null,
    points: Number(points) || 1,
    skill: skill || "General",
    topic: topic || skill || "General",
    difficulty: difficulty || "medium",
    language: language || (exam.languages?.[0]) || "en",
    tags: tags || [],
    codeTemplate: codeTemplate || "",
    maxFileSizeSec: maxFileSizeSec || 120
  });
  res.status(201).json(question);
});

router.delete("/:examId/questions/:qid", requireRole("admin", "author"), (req, res) => {
  const removed = db.remove("questions", req.params.qid);
  res.json({ removed: removed > 0 });
});

router.get("/meta/types", (req, res) => {
  res.json({ types: ["mcq", "multi", "subjective", "coding", "video_response", "file_upload"], languages: LANGUAGES });
});

export default router;
