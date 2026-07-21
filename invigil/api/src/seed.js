import { db } from "./db.js";
import { hashPassword } from "./auth.js";

db.reset();

const org = db.insert("organizations", {
  name: "Invigil Demo Corp",
  slug: "invigil-demo",
  plan: "enterprise",
  retentionDays: 90,
  whiteLabel: { logoUrl: "", primaryColor: "#0E9F8E", brandName: "Invigil" },
  createdAt: new Date().toISOString()
});

const admin = db.insert("users", {
  orgId: org.id, name: "Asha Menon", email: "admin@invigil.dev", role: "admin",
  passwordHash: hashPassword("admin1234")
});
const proctor = db.insert("users", {
  orgId: org.id, name: "Ravi Iyer", email: "proctor@invigil.dev", role: "proctor",
  passwordHash: hashPassword("proctor1234")
});
const author = db.insert("users", {
  orgId: org.id, name: "Neha Gupta", email: "author@invigil.dev", role: "author",
  passwordHash: hashPassword("author1234")
});
db.insert("users", {
  orgId: org.id, name: "Kiran Patel", email: "reviewer@invigil.dev", role: "reviewer",
  passwordHash: hashPassword("reviewer1234")
});

// Question bank (reusable)
const bankQs = [
  { type: "mcq", prompt: "What does GDPR stand for?", options: ["General Data Protection Regulation", "Global Digital Privacy Rules", "Government Data Policy Registry", "General Device Protection Rule"], correct: 0, skill: "Compliance", topic: "GDPR", difficulty: "easy", language: "en", tags: ["privacy", "eu"] },
  { type: "coding", prompt: "Write a function that returns the sum of an array of integers.", options: [], correct: null, skill: "Programming", topic: "Arrays", difficulty: "medium", language: "en", codeTemplate: "function sum(arr) {\n  // your code\n}", tags: ["javascript"] },
  { type: "subjective", prompt: "Explain the trade-off between precision and recall in 2-3 sentences.", options: [], correct: null, skill: "ML", topic: "Evaluation", difficulty: "medium", language: "en", tags: ["ml"] }
];
bankQs.forEach((q) => db.insert("questionBank", { orgId: org.id, ...q, points: 2, createdBy: author.id, createdAt: new Date().toISOString() }));

const exam = db.insert("exams", {
  orgId: org.id,
  title: "Data Fundamentals Certification",
  description: "Certifies core data-literacy: SQL, statistics, and data ethics.",
  durationMins: 45,
  proctoringLevel: "high",
  proctorMode: "hybrid",
  rulebook: { calculator: true, openBook: false, lockdown: true, breaks: 0 },
  settings: {
    shuffleQuestions: true, shuffleOptions: true, negativeMarking: 0.25,
    adaptiveDifficulty: false, requireIdentity: true, requireEnvironmentScan: true
  },
  sections: [
    { id: "sec1", title: "SQL & Statistics", durationMins: 25, order: 0, negativeMarking: 0.25, shuffleQuestions: true },
    { id: "sec2", title: "Ethics & Written", durationMins: 20, order: 1, negativeMarking: 0, shuffleQuestions: false }
  ],
  languages: ["en", "hi"],
  isPractice: false,
  createdBy: admin.id,
  createdAt: new Date().toISOString()
});

const practiceExam = db.insert("exams", {
  orgId: org.id,
  title: "Data Fundamentals — Practice Test",
  description: "Unproctored mock test to familiarize yourself with the format.",
  durationMins: 30,
  proctoringLevel: "low",
  proctorMode: "ai",
  rulebook: { calculator: true, openBook: true, lockdown: false, breaks: 1 },
  settings: { shuffleQuestions: true, shuffleOptions: true, negativeMarking: 0 },
  sections: [],
  languages: ["en"],
  isPractice: true,
  createdBy: author.id,
  createdAt: new Date().toISOString()
});

const questions = [
  { sectionId: "sec1", type: "mcq", prompt: "Which SQL clause filters rows before grouping?", options: ["WHERE", "HAVING", "GROUP BY", "ORDER BY"], correct: 0, skill: "SQL", topic: "Filtering", difficulty: "easy", points: 1, language: "en" },
  { sectionId: "sec1", type: "mcq", prompt: "The median is more robust than the mean against…", options: ["Large sample sizes", "Outliers", "Normal distributions", "Missing values"], correct: 1, skill: "Statistics", topic: "Central Tendency", difficulty: "medium", points: 1, language: "en" },
  { sectionId: "sec1", type: "multi", prompt: "Which are valid JOIN types in SQL? (select all)", options: ["INNER", "OUTER", "CROSS", "PARALLEL"], correct: [0, 1, 2], skill: "SQL", topic: "Joins", difficulty: "medium", points: 2, language: "en" },
  { sectionId: "sec1", type: "mcq", prompt: "A p-value of 0.03 at α=0.05 means…", options: ["Accept the null", "Reject the null", "Inconclusive", "Data is invalid"], correct: 1, skill: "Statistics", topic: "Hypothesis Testing", difficulty: "hard", points: 2, language: "en" },
  { sectionId: "sec2", type: "subjective", prompt: "In 3–4 sentences, explain why collecting minimal data is an ethical default.", options: [], correct: null, skill: "Data Ethics", topic: "Privacy", difficulty: "medium", points: 3, language: "en" },
  { sectionId: "sec2", type: "coding", prompt: "Write a SQL query to find the top 5 products by revenue.", options: [], correct: null, skill: "SQL", topic: "Aggregation", difficulty: "hard", points: 3, language: "en", codeTemplate: "SELECT ..." }
];
questions.forEach((q) => db.insert("questions", { examId: exam.id, ...q }));

// Practice exam gets subset
questions.slice(0, 3).forEach((q) => db.insert("questions", { examId: practiceExam.id, ...q }));

db.insert("rubrics", {
  examId: exam.id,
  questionId: null,
  criteria: [{ name: "Clarity", maxPoints: 1 }, { name: "Accuracy", maxPoints: 2 }],
  createdAt: new Date().toISOString()
});

const session = db.insert("sessions", {
  orgId: org.id,
  examId: exam.id,
  title: "Data Fundamentals — Cohort A (morning slot)",
  startsAt: new Date().toISOString(),
  endsAt: new Date(Date.now() + 3 * 3600 * 1000).toISOString(),
  timezone: "Asia/Kolkata",
  capacity: 500,
  concurrentLimit: 500,
  proctorRatio: "1:30",
  proctorMode: "hybrid",
  releaseRule: "reviewed",
  reattemptPolicy: "once",
  noShowPolicy: "reschedule_once",
  rescheduleAllowed: true,
  status: "scheduled"
});

db.insert("slots", {
  sessionId: session.id,
  label: "Morning IST",
  startsAt: session.startsAt,
  endsAt: new Date(Date.now() + 90 * 60000).toISOString(),
  timezone: "Asia/Kolkata",
  capacity: 250,
  enrolled: 0
});
db.insert("slots", {
  sessionId: session.id,
  label: "Afternoon IST",
  startsAt: new Date(Date.now() + 2 * 3600 * 1000).toISOString(),
  endsAt: session.endsAt,
  timezone: "Asia/Kolkata",
  capacity: 250,
  enrolled: 0
});

const cohort = [
  ["Priya Sharma", "priya@example.com"],
  ["Arjun Nair", "arjun@example.com"],
  ["Fatima Khan", "fatima@example.com"],
  ["Daniel Osei", "daniel@example.com"],
  ["Meera Reddy", "meera@example.com"]
];
cohort.forEach(([name, email]) => {
  const u = db.insert("users", { orgId: org.id, name, email, role: "candidate", passwordHash: hashPassword("exam1234") });
  db.insert("enrollments", { sessionId: session.id, candidateId: u.id, status: "assigned" });
});

db.insert("accommodations", {
  candidateId: db.find("users", (u) => u.email === "priya@example.com").id,
  extraTimePct: 25,
  screenReader: false,
  notes: "Extended time approved"
});

db.insert("webhooks", {
  orgId: org.id,
  url: "https://example.com/webhooks/invigil",
  events: ["exam.submitted", "result.published", "incident.flagged"],
  secret: "whsec_demo",
  active: true,
  createdAt: new Date().toISOString()
});

db.insert("integrations", {
  orgId: org.id,
  type: "sso",
  config: { provider: "oidc", clientId: "invigil-demo", issuer: "https://idp.example.com", enabled: false },
  active: false,
  createdAt: new Date().toISOString()
});

console.log("Seed complete — full product dataset.");
console.log("  Admin    : admin@invigil.dev / admin1234");
console.log("  Proctor  : proctor@invigil.dev / proctor1234");
console.log("  Author   : author@invigil.dev / author1234");
console.log("  Reviewer : reviewer@invigil.dev / reviewer1234");
console.log("  Candidate: priya@example.com / exam1234  (and arjun@, fatima@, daniel@, meera@)");
