import { Router } from "express";
import { db } from "../db.js";
import { authenticate, requireRole } from "../auth.js";
import { hashPassword } from "../auth.js";
import { audit, notify, fireWebhooks } from "../utils.js";
import { REATTEMPT_POLICIES, NOSHOW_POLICIES } from "../constants.js";

const router = Router();
router.use(authenticate);

router.get("/", (req, res) => {
  const sessions = db.all("sessions").map((s) => {
    const exam = db.find("exams", (e) => e.id === s.examId);
    const enrolled = db.filter("enrollments", (en) => en.sessionId === s.id);
    const active = db.filter("attempts", (a) => a.sessionId === s.id && a.status === "in_progress").length;
    return {
      ...s,
      examTitle: exam?.title || "(deleted exam)",
      enrolledCount: enrolled.length,
      activeAttempts: active
    };
  });
  res.json(sessions);
});

router.get("/:id", (req, res) => {
  const s = db.find("sessions", (x) => x.id === req.params.id);
  if (!s) return res.status(404).json({ error: "Session not found" });
  const exam = db.find("exams", (e) => e.id === s.examId);
  const enrollments = db.filter("enrollments", (en) => en.sessionId === s.id).map((en) => {
    const c = db.find("users", (u) => u.id === en.candidateId);
    const attempt = db.find("attempts", (a) => a.sessionId === s.id && a.candidateId === en.candidateId);
    return { ...en, candidate: c ? { id: c.id, name: c.name, email: c.email } : null, attempt: attempt || null };
  });
  const slots = db.filter("slots", (sl) => sl.sessionId === s.id);
  res.json({ ...s, exam, enrollments, slots });
});

router.post("/", requireRole("admin", "author"), (req, res) => {
  const { examId, title, startsAt, endsAt, capacity, proctorRatio, releaseRule, timezone, reattemptPolicy, noShowPolicy, rescheduleAllowed, concurrentLimit, proctorMode } = req.body || {};
  const exam = db.find("exams", (e) => e.id === examId);
  if (!exam) return res.status(400).json({ error: "Select a valid exam" });
  const session = db.insert("sessions", {
    orgId: req.user.orgId || null,
    examId,
    title: title || `${exam.title} — session`,
    startsAt: startsAt || new Date().toISOString(),
    endsAt: endsAt || new Date(Date.now() + 3 * 3600 * 1000).toISOString(),
    timezone: timezone || "UTC",
    capacity: Number(capacity) || 500,
    concurrentLimit: Number(concurrentLimit) || Number(capacity) || 500,
    proctorRatio: proctorRatio || "1:30",
    proctorMode: proctorMode || exam.proctorMode || "ai",
    releaseRule: releaseRule || "reviewed",
    reattemptPolicy: REATTEMPT_POLICIES.includes(reattemptPolicy) ? reattemptPolicy : "none",
    noShowPolicy: NOSHOW_POLICIES.includes(noShowPolicy) ? noShowPolicy : "reschedule_once",
    rescheduleAllowed: rescheduleAllowed !== false,
    status: "scheduled"
  });
  audit(req.user.id, "create", "session", session.id, title);
  res.status(201).json(session);
});

router.patch("/:id", requireRole("admin", "author", "proctor"), (req, res) => {
  const s = db.update("sessions", req.params.id, req.body || {});
  if (!s) return res.status(404).json({ error: "Session not found" });
  if (req.body?.status === "live") fireWebhooks(s.orgId, "session.live", { sessionId: s.id });
  res.json(s);
});

// Timezone-aware sub-slots
router.post("/:id/slots", requireRole("admin", "author"), (req, res) => {
  const session = db.find("sessions", (s) => s.id === req.params.id);
  if (!session) return res.status(404).json({ error: "Session not found" });
  const { startsAt, endsAt, capacity, timezone, label } = req.body || {};
  const slot = db.insert("slots", {
    sessionId: session.id,
    label: label || "Slot",
    startsAt: startsAt || session.startsAt,
    endsAt: endsAt || session.endsAt,
    timezone: timezone || session.timezone || "UTC",
    capacity: Number(capacity) || Math.floor(session.capacity / 2),
    enrolled: 0
  });
  res.status(201).json(slot);
});

// Reschedule candidate
router.post("/:id/reschedule", requireRole("admin", "author", "candidate"), (req, res) => {
  const session = db.find("sessions", (s) => s.id === req.params.id);
  if (!session) return res.status(404).json({ error: "Session not found" });
  if (!session.rescheduleAllowed) return res.status(400).json({ error: "Rescheduling not allowed for this session" });
  const candidateId = req.user.role === "candidate" ? req.user.id : req.body?.candidateId;
  const en = db.find("enrollments", (e) => e.sessionId === session.id && e.candidateId === candidateId);
  if (!en) return res.status(404).json({ error: "Enrollment not found" });
  if (en.rescheduleCount >= 1 && req.user.role === "candidate")
    return res.status(400).json({ error: "Reschedule limit reached" });
  const { newSlotId, newStartsAt } = req.body || {};
  db.update("enrollments", en.id, {
    status: "assigned",
    rescheduledAt: new Date().toISOString(),
    rescheduleCount: (en.rescheduleCount || 0) + 1,
    slotId: newSlotId || en.slotId,
    scheduledStart: newStartsAt || en.scheduledStart
  });
  notify(candidateId, "reschedule", `Your exam "${session.title}" has been rescheduled.`, { sessionId: session.id });
  res.json({ rescheduled: true });
});

// No-show handling
router.post("/:id/no-show/:candidateId", requireRole("admin", "proctor"), (req, res) => {
  const session = db.find("sessions", (s) => s.id === req.params.id);
  if (!session) return res.status(404).json({ error: "Session not found" });
  const en = db.find("enrollments", (e) => e.sessionId === session.id && e.candidateId === req.params.candidateId);
  if (!en) return res.status(404).json({ error: "Enrollment not found" });
  if (session.noShowPolicy === "forfeit") {
    db.update("enrollments", en.id, { status: "no_show", noShowAt: new Date().toISOString() });
  } else if (session.noShowPolicy === "reschedule_once") {
    db.update("enrollments", en.id, { status: "assigned", noShowAt: new Date().toISOString(), rescheduleEligible: true });
    notify(req.params.candidateId, "no_show", `You missed "${session.title}". You may reschedule once.`, { sessionId: session.id });
  } else {
    const extendTo = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
    db.update("enrollments", en.id, { status: "assigned", extendedUntil: extendTo });
    notify(req.params.candidateId, "no_show", `Your exam window has been extended 24 hours.`, { sessionId: session.id });
  }
  audit(req.user.id, "no_show", "enrollment", en.id);
  res.json({ handled: true, policy: session.noShowPolicy });
});

// Bulk enrollment
router.post("/:id/enroll", requireRole("admin", "author"), (req, res) => {
  const session = db.find("sessions", (s) => s.id === req.params.id);
  if (!session) return res.status(404).json({ error: "Session not found" });
  const list = Array.isArray(req.body?.candidates) ? req.body.candidates : [];
  if (!list.length) return res.status(400).json({ error: "Provide at least one candidate" });

  const already = db.filter("enrollments", (en) => en.sessionId === session.id).length;
  const room = session.capacity - already;
  if (list.length > room)
    return res.status(400).json({ error: `Session capacity exceeded. Room for ${room} more.` });

  const results = { created: 0, reused: 0, enrolled: 0, skipped: 0, notified: 0 };
  for (const entry of list) {
    const email = String(entry.email || "").toLowerCase().trim();
    if (!email) { results.skipped++; continue; }
    let user = db.find("users", (u) => u.email === email);
    if (!user) {
      user = db.insert("users", {
        name: entry.name || email.split("@")[0],
        email, role: "candidate",
        orgId: session.orgId || null,
        passwordHash: hashPassword("exam1234")
      });
      results.created++;
    } else results.reused++;

    const dup = db.find("enrollments", (en) => en.sessionId === session.id && en.candidateId === user.id);
    if (dup) { results.skipped++; continue; }
    db.insert("enrollments", { sessionId: session.id, candidateId: user.id, status: "assigned", slotId: entry.slotId || null });
    notify(user.id, "enrollment", `You've been enrolled in "${session.title}".`, { sessionId: session.id });
    results.enrolled++;
    results.notified++;
  }
  fireWebhooks(session.orgId, "candidates.enrolled", { sessionId: session.id, ...results });
  res.status(201).json(results);
});

export default router;
