import { Router } from "express";
import { db } from "../db.js";
import { authenticate, requireRole } from "../auth.js";
import { QUESTION_TYPES, LANGUAGES } from "../constants.js";
import { audit } from "../utils.js";

const router = Router();
router.use(authenticate);

router.get("/", requireRole("admin", "author"), (req, res) => {
  const orgId = req.user.orgId;
  const items = db.all("questionBank").filter((q) => !orgId || q.orgId === orgId);
  res.json(items);
});

router.get("/tags", requireRole("admin", "author"), (req, res) => {
  const items = db.all("questionBank");
  const skills = [...new Set(items.map((q) => q.skill).filter(Boolean))];
  const topics = [...new Set(items.map((q) => q.topic).filter(Boolean))];
  const difficulties = [...new Set(items.map((q) => q.difficulty).filter(Boolean))];
  res.json({ skills, topics, difficulties, types: QUESTION_TYPES, languages: LANGUAGES });
});

router.post("/", requireRole("admin", "author"), (req, res) => {
  const { type, prompt, options, correct, points, skill, topic, difficulty, language, tags, codeTemplate, maxFileSizeSec } = req.body || {};
  if (!prompt) return res.status(400).json({ error: "Prompt is required" });
  if (type && !QUESTION_TYPES.includes(type)) return res.status(400).json({ error: "Invalid question type" });
  const q = db.insert("questionBank", {
    orgId: req.user.orgId || null,
    type: type || "mcq",
    prompt,
    options: options || [],
    correct: correct ?? null,
    points: Number(points) || 1,
    skill: skill || "General",
    topic: topic || skill || "General",
    difficulty: difficulty || "medium",
    language: language || "en",
    tags: tags || [],
    codeTemplate: codeTemplate || "",
    maxFileSizeSec: maxFileSizeSec || 120,
    createdBy: req.user.id,
    createdAt: new Date().toISOString()
  });
  audit(req.user.id, "create", "questionBank", q.id);
  res.status(201).json(q);
});

router.post("/import-to-exam/:examId", requireRole("admin", "author"), (req, res) => {
  const exam = db.find("exams", (e) => e.id === req.params.examId);
  if (!exam) return res.status(404).json({ error: "Exam not found" });
  const ids = Array.isArray(req.body?.questionIds) ? req.body.questionIds : [];
  let imported = 0;
  for (const qid of ids) {
    const src = db.find("questionBank", (q) => q.id === qid);
    if (!src) continue;
    db.insert("questions", {
      examId: exam.id,
      bankQuestionId: src.id,
      type: src.type, prompt: src.prompt, options: src.options, correct: src.correct,
      points: src.points, skill: src.skill, topic: src.topic, difficulty: src.difficulty,
      language: src.language, tags: src.tags, codeTemplate: src.codeTemplate,
      maxFileSizeSec: src.maxFileSizeSec, sectionId: req.body?.sectionId || null
    });
    imported++;
  }
  res.json({ imported });
});

router.delete("/:id", requireRole("admin", "author"), (req, res) => {
  const removed = db.remove("questionBank", req.params.id);
  res.json({ removed: removed > 0 });
});

export default router;
