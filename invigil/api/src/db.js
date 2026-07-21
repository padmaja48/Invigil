// JSON-file-backed store. One file, atomic writes, in-memory cache.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DB_PATH = resolve(__dirname, "../data/db.json");

const EMPTY = {
  organizations: [],   // { id, name, slug, theme, plan, retentionDays, whiteLabel }
  users: [],           // { id, orgId, name, email, role, passwordHash, accommodations }
  questionBank: [],    // standalone reusable questions
  exams: [],           // full exam definitions with settings + sections
  questions: [],       // exam-attached questions
  sessions: [],        // scheduled exam slots
  slots: [],           // sub-slots within a session (timezone-aware)
  enrollments: [],     // candidate ↔ session
  attempts: [],        // live + practice attempts
  incidents: [],       // proctoring flags with evidence
  results: [],         // scored outcomes
  gradingTasks: [],    // manual grading queue
  rubrics: [],         // subjective grading rubrics
  appeals: [],         // dispute resolution workflow
  identityChecks: [],  // ID upload, selfie match, room scan
  proctorQueue: [],    // hybrid/live proctor review queue
  notifications: [],   // in-app + email queue
  auditLogs: [],       // compliance audit trail
  webhooks: [],        // outbound integrations
  webhookDeliveries: [],
  integrations: [],    // SSO, LMS, HRMS
  accommodations: [], // { id, candidateId, extraTimePct, screenReader, notes }
};

let cache = null;

function load() {
  if (cache) return cache;
  if (!existsSync(DB_PATH)) {
    mkdirSync(dirname(DB_PATH), { recursive: true });
    writeFileSync(DB_PATH, JSON.stringify(EMPTY, null, 2));
    cache = structuredClone(EMPTY);
    return cache;
  }
  cache = JSON.parse(readFileSync(DB_PATH, "utf8"));
  for (const k of Object.keys(EMPTY)) if (!cache[k]) cache[k] = [];
  return cache;
}

function persist() {
  writeFileSync(DB_PATH, JSON.stringify(cache, null, 2));
}

export const db = {
  get data() { return load(); },
  save() { persist(); },
  reset() { cache = structuredClone(EMPTY); persist(); return cache; },

  insert(collection, row) {
    const data = load();
    const record = { id: crypto.randomUUID(), ...row };
    data[collection].push(record);
    persist();
    return record;
  },
  find(collection, predicate) {
    return load()[collection].find(predicate);
  },
  filter(collection, predicate) {
    return load()[collection].filter(predicate);
  },
  update(collection, id, patch) {
    const data = load();
    const row = data[collection].find((r) => r.id === id);
    if (!row) return null;
    Object.assign(row, patch);
    persist();
    return row;
  },
  remove(collection, id) {
    const data = load();
    const before = data[collection].length;
    data[collection] = data[collection].filter((r) => r.id !== id);
    persist();
    return before - data[collection].length;
  },
  all(collection) {
    return load()[collection];
  }
};
