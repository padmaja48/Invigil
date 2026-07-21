import { api, auth, toast } from "./api.js";
import { ProctorEngine } from "./proctor.js";
import { subscribeSession, subscribeAttempt, subscribeUser, closeAllStreams } from "./realtime.js";
import {
  isAdmin, adminShell, candidateShell, head, timeline, timelineRow,
  modal, closeModal, h, esc, fmtTime, fmtDate, typeBadge, questionInput, filterBySection
} from "./ui.js";
import { registerAdminRoutes } from "./admin-pages.js";

const app = document.getElementById("app");
const routes = [];
const route = (re, fn) => routes.push([re, fn]);

async function render() {
  const hash = location.hash.slice(1) || "/";
  if (!auth.token && hash !== "/login") { location.hash = "/login"; return; }
  for (const [re, fn] of routes) {
    const m = hash.match(re);
    if (m) { try { await fn(...m.slice(1)); } catch (e) { toast(e.message, true); } return; }
  }
  location.hash = auth.token ? (isAdmin() ? "/admin" : "/home") : "/login";
}
window.addEventListener("hashchange", render);
const logout = () => { closeAllStreams(); auth.clear(); location.hash = "/login"; };

let liveUnsub = null;
function bindLive(unsub) {
  liveUnsub?.();
  liveUnsub = unsub;
}

registerAdminRoutes((re, fn) => route(re, (...args) => fn(app, render, ...args)));

// ==================================================================
// LOGIN
// ==================================================================
route(/^\/login$/, async () => {
  const el = h(`
    <div class="auth">
      <div class="auth-art">
        <div class="brand"><div class="brand-mark"></div><div class="brand-name">Invig<span style="color:var(--teal)">i</span>l</div></div>
        <div>
          <div class="auth-tag">The full exam lifecycle, <em>standalone</em>.</div>
          <p class="auth-sub">Authoring → scheduling → proctoring → grading → analytics. Every flag is explainable. Candidates can dispute. Fairness is the product.</p>
        </div>
        <div class="auth-telemetry">
          <div><span class="g">✓</span> &nbsp; AI + live hybrid proctoring</div>
          <div><span class="g">✓</span> &nbsp; Question bank · coding · video · file upload</div>
          <div><span class="g">✓</span> &nbsp; SSO · webhooks · multi-tenant white-label</div>
          <div><span class="g">50,000+</span> concurrent sessions per slot</div>
        </div>
      </div>
      <div class="auth-form-wrap">
        <form class="auth-form">
          <h2>Sign in</h2>
          <p class="muted" style="margin-bottom:18px">Continue to your exam workspace.</p>
          <div class="field"><label>Email</label><input name="email" type="email" required autocomplete="username" /></div>
          <div class="field"><label>Password</label><input name="password" type="password" required autocomplete="current-password" /></div>
          <button class="btn btn-teal" style="width:100%" type="submit">Sign in</button>
          <div class="auth-hint">
            <div style="margin-bottom:6px">Demo accounts:</div>
            <div class="role-chips">
              <button type="button" class="role-chip" data-e="admin@invigil.dev" data-p="admin1234">Admin</button>
              <button type="button" class="role-chip" data-e="proctor@invigil.dev" data-p="proctor1234">Proctor</button>
              <button type="button" class="role-chip" data-e="author@invigil.dev" data-p="author1234">Author</button>
              <button type="button" class="role-chip" data-e="reviewer@invigil.dev" data-p="reviewer1234">Reviewer</button>
              <button type="button" class="role-chip" data-e="priya@example.com" data-p="exam1234">Candidate</button>
            </div>
          </div>
        </form>
      </div>
    </div>`);
  const form = el.querySelector("form");
  el.querySelectorAll(".role-chip").forEach((c) => c.onclick = () => {
    form.email.value = c.dataset.e; form.password.value = c.dataset.p;
  });
  form.onsubmit = async (e) => {
    e.preventDefault();
    try {
      const { token, user } = await api.post("/auth/login", { email: form.email.value, password: form.password.value });
      auth.set(token, user);
      location.hash = isAdmin() ? "/admin" : "/home";
    } catch (err) { toast(err.message, true); }
  };
  app.replaceChildren(el);
});

// ==================================================================
// ADMIN — DASHBOARD
// ==================================================================
route(/^\/admin$/, async () => {
  const ov = await api.get("/results/analytics/overview");
  const sessions = await api.get("/sessions");
  const live = sessions.filter((s) => s.status === "live");
  let incidents = [];
  for (const s of live) incidents = incidents.concat(await api.get(`/proctoring/sessions/${s.id}/incidents`));
  incidents.sort((a, b) => new Date(b.at) - new Date(a.at));

  const stat = (k, v, alert) => `<div class="card stat ${alert ? "alert" : ""}"><div class="k">${k}</div><div class="v">${v}</div></div>`;
  const body = h(`<div>
    ${head("Overview", "Dashboard", "Live integrity, grading queues, and concurrency across all sessions.")}
    <div class="grid cols-4" style="margin-bottom:20px">
      ${stat("Exams", ov.exams)}${stat("Live sessions", ov.liveSessions)}
      ${stat("In progress", ov.attemptsInProgress)}${stat("Open flags", ov.openFlags, ov.openFlags > 0)}
    </div>
    <div class="grid cols-3" style="margin-bottom:20px">
      ${stat("Grading queue", ov.gradingQueue)}${stat("Proctor queue", ov.proctorQueue)}${stat("Open appeals", ov.appealsOpen)}
    </div>
    <div class="grid cols-2">
      <div class="card card-pad">
        <div class="spread" style="margin-bottom:14px"><h3>Live sessions</h3><span class="badge teal">${live.length} running</span></div>
        ${live.length ? live.map((s) => `
          <a class="spread" href="#/admin/sessions/${s.id}" style="padding:12px 0;border-bottom:1px solid var(--line)">
            <div><div style="font-weight:500">${esc(s.title)}</div><div class="muted" style="font-size:13px">${esc(s.examTitle)} · ${s.activeAttempts || 0} active</div></div>
            <span class="badge grey">${s.enrolledCount}/${s.capacity}</span>
          </a>`).join("") : `<div class="empty">No sessions are live right now.</div>`}
      </div>
      ${timeline("Global integrity feed", incidents.slice(0, 40), { live: live.length > 0 })}
    </div>
  </div>`);
  app.replaceChildren(adminShell("dash", body, logout));
});

// ==================================================================
// ADMIN — EXAMS
// ==================================================================
route(/^\/admin\/exams$/, async () => {
  const exams = await api.get("/exams");
  const body = h(`<div>
    ${head("Authoring", "Exams", "Build exams with sections, shuffling, negative marking, and multi-language support.")}
    <div class="spread" style="margin-bottom:16px"><h3>All exams</h3><button class="btn btn-teal btn-sm" id="new">+ New exam</button></div>
    <div class="card"><table>
      <thead><tr><th>Exam</th><th>Proctoring</th><th>Questions</th><th>Sections</th><th>Duration</th><th></th></tr></thead>
      <tbody>${exams.map((e) => `<tr>
        <td><div style="font-weight:500">${esc(e.title)}</div><div class="muted" style="font-size:13px">${esc(e.description)}</div></td>
        <td><span class="badge ${e.proctoringLevel === "high" ? "high" : "medium"}">${e.proctoringLevel}</span></td>
        <td class="mono">${e.questionCount}</td>
        <td class="mono">${e.sectionCount || 0}</td>
        <td class="mono">${e.durationMins}m</td>
        <td class="right"><a class="link" href="#/admin/exams/${e.id}">Open →</a></td>
      </tr>`).join("")}</tbody>
    </table></div>
  </div>`);
  body.querySelector("#new").onclick = () => openExamModal();
  app.replaceChildren(adminShell("exams", body, logout));
});

function openExamModal() {
  const m = modal(`
    <h3 style="margin-bottom:16px">New exam</h3>
    <div class="field"><label>Title</label><input name="title" placeholder="e.g. Java Screening Test" /></div>
    <div class="field"><label>Description</label><input name="description" /></div>
    <div class="grid cols-2">
      <div class="field"><label>Duration (min)</label><input name="durationMins" type="number" value="45" /></div>
      <div class="field"><label>Proctoring</label><select name="proctoringLevel"><option value="low">Low</option><option value="medium" selected>Medium</option><option value="high">High</option><option value="hybrid">Hybrid</option></select></div>
    </div>
    <div class="grid cols-2">
      <div class="field"><label>Proctor mode</label><select name="proctorMode"><option value="ai">AI only</option><option value="hybrid" selected>Hybrid</option><option value="live">Live human</option></select></div>
      <div class="field"><label>Negative marking</label><input name="neg" type="number" step="0.25" value="0" /></div>
    </div>
    <label class="row" style="font-size:14px"><input type="checkbox" name="shuffle" checked style="width:18px" /> Shuffle questions & options</label>
    <label class="row" style="font-size:14px;margin-top:8px"><input type="checkbox" name="identity" style="width:18px" /> Require identity verification</label>
    <div class="row" style="margin-top:12px;justify-content:flex-end">
      <button class="btn btn-ghost btn-sm" data-close>Cancel</button><button class="btn btn-teal btn-sm" id="save">Create</button>
    </div>`);
  m.querySelector("#save").onclick = async () => {
    const f = (s) => m.querySelector(s);
    try {
      const exam = await api.post("/exams", {
        title: f("[name=title]").value, description: f("[name=description]").value,
        durationMins: f("[name=durationMins]").value, proctoringLevel: f("[name=proctoringLevel]").value,
        proctorMode: f("[name=proctorMode]").value,
        settings: { shuffleQuestions: f("[name=shuffle]").checked, shuffleOptions: f("[name=shuffle]").checked,
          negativeMarking: Number(f("[name=neg]").value), requireIdentity: f("[name=identity]").checked }
      });
      closeModal(); toast("Exam created"); location.hash = `/admin/exams/${exam.id}`;
    } catch (e) { toast(e.message, true); }
  };
}

route(/^\/admin\/exams\/(.+)$/, async (id) => {
  const exam = await api.get(`/exams/${id}`);
  const body = h(`<div>
    ${head("Exam", exam.title, exam.description)}
    <div class="pill-row" style="margin-bottom:20px">
      <span class="badge ${exam.proctoringLevel === "high" ? "high" : "medium"}">${exam.proctoringLevel} proctoring</span>
      <span class="badge indigo">${exam.proctorMode || "ai"} mode</span>
      <span class="badge grey">${exam.durationMins} min</span>
      <span class="badge grey">${(exam.languages || ["en"]).join(", ")}</span>
      ${exam.settings?.negativeMarking ? `<span class="badge medium">−${exam.settings.negativeMarking} marking</span>` : ""}
    </div>
    <div class="spread" style="margin-bottom:14px"><h3>Questions (${exam.questions.length})</h3>
      <div class="row"><button class="btn btn-ghost btn-sm" id="import">Import from bank</button><button class="btn btn-teal btn-sm" id="addq">+ Add question</button></div>
    </div>
    <div class="grid">${exam.questions.map((q, i) => `
      <div class="card card-pad">
        <div class="spread"><span class="q-num">Q${i + 1} · ${typeBadge(q.type)} · ${q.points} pt</span>
          <span class="pill-row"><span class="badge grey">${esc(q.skill)}</span><span class="badge grey">${q.difficulty}</span>
          <button class="link" data-del="${q.id}">remove</button></span></div>
        <div class="q-prompt" style="font-size:15px;margin:10px 0 6px">${esc(q.prompt)}</div>
      </div>`).join("")}</div>
  </div>`);
  body.querySelector("#addq").onclick = () => openQuestionModal(exam.id);
  body.querySelector("#import").onclick = async () => {
    const bank = await api.get("/question-bank");
    if (!bank.length) return toast("Bank is empty", true);
    const r = await api.post(`/question-bank/import-to-exam/${exam.id}`, { questionIds: bank.slice(0, 3).map((q) => q.id) });
    toast(`Imported ${r.imported} questions`); render();
  };
  body.querySelectorAll("[data-del]").forEach((b) => b.onclick = async () => {
    await api.del(`/exams/${exam.id}/questions/${b.dataset.del}`); toast("Removed"); render();
  });
  app.replaceChildren(adminShell("exams", body, logout));
});

function openQuestionModal(examId) {
  const m = modal(`
    <h3 style="margin-bottom:16px">Add question</h3>
    <div class="field"><label>Type</label><select name="type">
      <option value="mcq">MCQ</option><option value="multi">Multi</option><option value="subjective">Written</option>
      <option value="coding">Coding</option><option value="video_response">Video</option><option value="file_upload">File</option>
    </select></div>
    <div class="field"><label>Prompt</label><textarea name="prompt"></textarea></div>
    <div id="optsWrap"><label>Options</label><div id="opts"></div><button class="link" id="addopt" type="button">+ option</button></div>
    <div class="grid cols-3" style="margin-top:12px">
      <div class="field"><label>Skill</label><input name="skill" value="General" /></div>
      <div class="field"><label>Difficulty</label><select name="difficulty"><option>easy</option><option selected>medium</option><option>hard</option></select></div>
      <div class="field"><label>Points</label><input name="points" type="number" value="1" /></div>
    </div>
    <div class="row" style="justify-content:flex-end"><button class="btn btn-ghost btn-sm" data-close>Cancel</button><button class="btn btn-teal btn-sm" id="save">Add</button></div>`);
  const optsEl = m.querySelector("#opts");
  const typeSel = m.querySelector("[name=type]");
  const addOpt = (val = "") => {
    const row = h(`<div class="row" style="margin:6px 0"><input class="opt-mark" type="checkbox" style="width:18px" />
      <input class="opt-text" style="flex:1;padding:8px;border:1px solid var(--line);border-radius:7px" value="${esc(val)}" />
      <button class="link opt-rm" type="button">✕</button></div>`);
    row.querySelector(".opt-rm").onclick = () => row.remove();
    optsEl.appendChild(row);
  };
  ["", "", "", ""].forEach(() => addOpt());
  m.querySelector("#addopt").onclick = () => addOpt();
  const syncType = () => {
    const t = typeSel.value;
    m.querySelector("#optsWrap").style.display = ["mcq", "multi"].includes(t) ? "block" : "none";
  };
  typeSel.onchange = syncType; syncType();
  m.querySelector("#save").onclick = async () => {
    const type = typeSel.value;
    const rows = [...optsEl.querySelectorAll(".row")];
    const options = rows.map((r) => r.querySelector(".opt-text").value).filter(Boolean);
    const marks = rows.map((r, i) => r.querySelector(".opt-mark").checked ? i : -1).filter((i) => i >= 0);
    const correct = type === "subjective" || type === "coding" ? null : type === "multi" ? marks : (marks[0] ?? 0);
    try {
      await api.post(`/exams/${examId}/questions`, {
        type, prompt: m.querySelector("[name=prompt]").value,
        options: ["mcq", "multi"].includes(type) ? options : [],
        correct, skill: m.querySelector("[name=skill]").value,
        difficulty: m.querySelector("[name=difficulty]").value, points: m.querySelector("[name=points]").value
      });
      closeModal(); toast("Question added"); render();
    } catch (e) { toast(e.message, true); }
  };
}

// ==================================================================
// ADMIN — SESSIONS
// ==================================================================
route(/^\/admin\/sessions$/, async () => {
  const sessions = await api.get("/sessions");
  const body = h(`<div>
    ${head("Scheduling", "Sessions", "Bulk enrollment, timezone slots, rescheduling, and reattempt policies.")}
    <div class="spread" style="margin-bottom:16px"><h3>All sessions</h3><button class="btn btn-teal btn-sm" id="new">+ Schedule</button></div>
    <div class="card"><table>
      <thead><tr><th>Session</th><th>Status</th><th>Enrolled</th><th>Active</th><th>Timezone</th><th></th></tr></thead>
      <tbody>${sessions.map((s) => `<tr>
        <td><div style="font-weight:500">${esc(s.title)}</div><div class="muted" style="font-size:13px">${esc(s.examTitle)}</div></td>
        <td><span class="badge ${s.status === "live" ? "high" : "indigo"}">${s.status}</span></td>
        <td class="mono">${s.enrolledCount}/${s.capacity}</td>
        <td class="mono">${s.activeAttempts || 0}</td>
        <td class="mono">${esc(s.timezone || "UTC")}</td>
        <td class="right"><a class="link" href="#/admin/sessions/${s.id}">Monitor →</a></td>
      </tr>`).join("")}</tbody>
    </table></div>
  </div>`);
  body.querySelector("#new").onclick = () => openSessionModal();
  app.replaceChildren(adminShell("sessions", body, logout));
});

async function openSessionModal() {
  const exams = await api.get("/exams");
  const m = modal(`
    <h3 style="margin-bottom:16px">Schedule session</h3>
    <div class="field"><label>Exam</label><select name="examId">${exams.filter((e) => !e.isPractice).map((e) => `<option value="${e.id}">${esc(e.title)}</option>`).join("")}</select></div>
    <div class="field"><label>Title</label><input name="title" /></div>
    <div class="grid cols-3">
      <div class="field"><label>Capacity</label><input name="capacity" type="number" value="500" /></div>
      <div class="field"><label>Timezone</label><select name="tz"><option value="UTC">UTC</option><option value="Asia/Kolkata" selected>Asia/Kolkata</option><option value="America/New_York">America/New_York</option></select></div>
      <div class="field"><label>Reattempt</label><select name="reattempt"><option value="none">None</option><option value="once" selected>Once</option><option value="unlimited">Unlimited</option></select></div>
    </div>
    <div class="row" style="justify-content:flex-end"><button class="btn btn-ghost btn-sm" data-close>Cancel</button><button class="btn btn-teal btn-sm" id="save">Schedule</button></div>`);
  m.querySelector("#save").onclick = async () => {
    const f = (s) => m.querySelector(s);
    try {
      const s = await api.post("/sessions", {
        examId: f("[name=examId]").value, title: f("[name=title]").value,
        capacity: f("[name=capacity]").value, timezone: f("[name=tz]").value,
        reattemptPolicy: f("[name=reattempt]").value
      });
      closeModal(); toast("Scheduled"); location.hash = `/admin/sessions/${s.id}`;
    } catch (e) { toast(e.message, true); }
  };
}

let monitorTimer = null;
route(/^\/admin\/sessions\/(.+)$/, async (id) => {
  if (monitorTimer) clearInterval(monitorTimer);
  bindLive(null);
  const [session, incidents, results, integrity, realtime] = await Promise.all([
    api.get(`/sessions/${id}`), api.get(`/proctoring/sessions/${id}/incidents`),
    api.get(`/results/sessions/${id}`), api.get(`/results/analytics/sessions/${id}/integrity`),
    api.get(`/results/analytics/realtime/${id}`)
  ]);

  const statusColor = (st) => ({ assigned: "grey", checked: "indigo", in_progress: "high", submitted: "teal", terminated: "high" }[st] || "grey");
  const integrityBar = (score) => {
    const cls = score >= 80 ? "" : score >= 55 ? "warn" : "bad";
    return `<div class="bar ${cls}" style="width:70px"><i style="width:${score}%"></i></div>`;
  };

  const body = h(`<div>
    ${head("Live monitoring", session.title, session.exam?.title)}
    <div class="pill-row" style="margin-bottom:18px">
      <span class="badge ${session.status === "live" ? "high" : "indigo"}">${session.status}</span>
      <span class="badge grey">${realtime.inProgress} in progress · ${realtime.submitted} submitted</span>
      <span class="badge grey">${session.enrollments.length}/${session.capacity}</span>
      <span class="badge indigo">${esc(session.timezone || "UTC")}</span>
      <button class="btn btn-ghost btn-sm" id="enroll">Bulk enroll</button>
      <button class="btn btn-ghost btn-sm" id="generate">Simulate 500-seat fill</button>
      <button class="btn btn-ghost btn-sm" id="export">Export CSV</button>
    </div>
    <div class="grid cols-2" style="margin-bottom:20px">
      <div class="card card-pad"><h3 style="margin-bottom:12px">Candidate grid <span class="badge teal" id="live-stats">${realtime.inProgress} live</span></h3>
        <table><thead><tr><th>Candidate</th><th>Status</th><th>Integrity</th><th></th></tr></thead>
        <tbody id="cand-grid">${session.enrollments.map((en) => {
          const a = en.attempt;
          return `<tr><td>${esc(en.candidate?.name || "—")}</td>
            <td><span class="badge ${statusColor(en.status)}">${en.status.replace("_", " ")}</span></td>
            <td>${a?.integrityScore != null ? integrityBar(a.integrityScore) : "—"}</td>
            <td class="right">${a?.status === "in_progress" ? `<button class="link" data-intervene="${a.id}">intervene</button>` : ""}</td></tr>`;
        }).join("")}</tbody></table>
      </div>
      ${timeline("Integrity feed", incidents, { live: session.status === "live" })}
    </div>
    <div class="grid cols-4" style="margin-bottom:20px">
      <div class="card stat"><div class="k">Incidents</div><div class="v">${integrity.totalIncidents}</div></div>
      <div class="card stat"><div class="k">High severity</div><div class="v">${integrity.bySeverity.high}</div></div>
      <div class="card stat"><div class="k">Flagged</div><div class="v">${integrity.flaggedAttempts}</div></div>
      <div class="card stat"><div class="k">Dismissed</div><div class="v">${integrity.dismissed || 0}</div></div>
    </div>
    <div class="spread" style="margin-bottom:12px"><h3>Results</h3><button class="btn btn-teal btn-sm" id="publishall">Publish all</button></div>
    <div class="card"><table>
      <thead><tr><th>Candidate</th><th>Score</th><th>Percentile</th><th>Integrity</th><th>Status</th></tr></thead>
      <tbody>${results.length ? results.map((r) => `<tr>
        <td>${esc(r.candidate?.name || "—")}</td><td class="mono">${r.score}/${r.max}</td>
        <td class="mono">${r.percentile != null ? r.percentile + "%" : "—"}</td>
        <td class="mono">${r.integrityScore ?? "—"}</td>
        <td><span class="badge ${r.status === "published" ? "teal" : "medium"}">${r.status}</span></td>
      </tr>`).join("") : `<tr><td colspan="5" class="muted" style="text-align:center;padding:24px">No submissions yet.</td></tr>`}</tbody>
    </table></div>
  </div>`);

  body.querySelector("#export").onclick = () => api.download(`/results/sessions/${id}/export`, `session-${id}.csv`).catch((e) => toast(e.message, true));
  body.querySelector("#enroll").onclick = () => openEnrollModal(id);
  body.querySelector("#generate").onclick = async () => {
    const n = session.capacity - session.enrollments.length;
    if (n <= 0) return toast("At capacity");
    const batch = Array.from({ length: Math.min(n, 500) }, (_, i) => ({
      name: `Candidate ${session.enrollments.length + i + 1}`,
      email: `cand_${session.id.slice(0, 6)}_${session.enrollments.length + i + 1}@example.com`
    }));
    const res = await api.post(`/sessions/${id}/enroll`, { candidates: batch });
    toast(`Enrolled ${res.enrolled}`); render();
  };
  body.querySelector("#publishall").onclick = async () => {
    const res = await api.post(`/results/sessions/${id}/publish-all`, {});
    toast(`Published ${res.published}`); render();
  };
  body.querySelectorAll("[data-intervene]").forEach((b) => b.onclick = () => openInterveneModal(b.dataset.intervene));
  app.replaceChildren(adminShell("sessions", body, logout));

  const refreshSession = async () => {
    try {
      const [freshSession, freshIncidents, freshRealtime] = await Promise.all([
        api.get(`/sessions/${id}`),
        api.get(`/proctoring/sessions/${id}/incidents`),
        api.get(`/results/analytics/realtime/${id}`)
      ]);
      const grid = body.querySelector("#cand-grid");
      if (grid) {
        grid.innerHTML = freshSession.enrollments.map((en) => {
          const a = en.attempt;
          return `<tr><td>${esc(en.candidate?.name || "—")}</td>
            <td><span class="badge ${statusColor(en.status)}">${en.status.replace("_", " ")}</span></td>
            <td>${a?.integrityScore != null ? integrityBar(a.integrityScore) : "—"}</td>
            <td class="right">${a?.status === "in_progress" ? `<button class="link" data-intervene="${a.id}">intervene</button>` : ""}</td></tr>`;
        }).join("");
        grid.querySelectorAll("[data-intervene]").forEach((b) => b.onclick = () => openInterveneModal(b.dataset.intervene));
      }
      const feed = body.querySelector(".tl-feed");
      if (feed) feed.innerHTML = freshIncidents.length ? freshIncidents.map(timelineRow).join("") : `<div class="tl-empty">No events yet.</div>`;
      const stats = body.querySelector("#live-stats");
      if (stats) stats.textContent = `${freshRealtime.inProgress} live · ${freshRealtime.submitted} done`;
    } catch { /* ignore */ }
  };

  bindLive(subscribeSession(id, {
    incident: () => refreshSession(),
    proctor_action: () => refreshSession(),
    attempt_started: () => refreshSession(),
    attempt_submitted: () => refreshSession()
  }));

  if (session.status === "live") {
    monitorTimer = setInterval(() => {
      if (!location.hash.includes(id)) { clearInterval(monitorTimer); return; }
      refreshSession();
    }, 15000);
  }
});

function openEnrollModal(sessionId) {
  const m = modal(`
    <h3>Bulk enroll</h3>
    <p class="muted" style="font-size:13px;margin:8px 0">One per line: Name, email. Auto-notifications sent.</p>
    <div class="field"><textarea name="csv" style="min-height:120px" placeholder="Priya Sharma, priya@example.com"></textarea></div>
    <div class="row" style="justify-content:flex-end"><button class="btn btn-ghost btn-sm" data-close>Cancel</button><button class="btn btn-teal btn-sm" id="save">Enroll</button></div>`);
  m.querySelector("#save").onclick = async () => {
    const candidates = m.querySelector("[name=csv]").value.split("\n").map((l) => l.trim()).filter(Boolean)
      .map((l) => { const [name, email] = l.split(",").map((x) => x?.trim()); return { name, email }; });
    try {
      const res = await api.post(`/sessions/${sessionId}/enroll`, { candidates });
      closeModal(); toast(`Enrolled ${res.enrolled} · notified ${res.notified}`); render();
    } catch (e) { toast(e.message, true); }
  };
}

function openInterveneModal(attemptId) {
  const m = modal(`
    <h3>Proctor intervention</h3>
    <div class="row" style="margin-top:12px">
      <button class="btn btn-ghost btn-sm" data-a="warn">Warn</button>
      <button class="btn btn-ghost btn-sm" data-a="pause">Pause</button>
      <button class="btn btn-coral btn-sm" data-a="terminate">Terminate</button>
    </div>`);
  m.querySelectorAll("[data-a]").forEach((b) => b.onclick = async () => {
    await api.post(`/proctoring/attempts/${attemptId}/intervene`, { action: b.dataset.a });
    closeModal(); toast(`Intervention: ${b.dataset.a}`); render();
  });
}

// ==================================================================
// CANDIDATE — HOME / PRACTICE / NOTIFICATIONS
// ==================================================================
route(/^\/home$/, async () => {
  const list = await api.get("/attempts/my-sessions");
  const acc = auth.user?.accommodations;
  const body = h(`<div>
    ${head("Your exams", "Upcoming & active", "System check → identity verification → exam. Every flag is explainable.")}
    ${acc ? `<div class="card card-pad" style="margin-bottom:16px;border-left:3px solid var(--indigo)">
      <div style="font-weight:500">Accommodations active</div>
      <div class="muted" style="font-size:13px">+${acc.extraTimePct}% extra time${acc.screenReader ? " · screen reader mode" : ""}</div></div>` : ""}
    ${list.length ? `<div class="grid">${list.map((row) => {
      const done = row.attempt?.status === "submitted";
      return `<div class="card card-pad spread">
        <div><div style="font-weight:600;font-size:16px">${esc(row.exam?.title || "")}</div>
          <div class="muted" style="font-size:13px;margin-top:2px">${esc(row.exam?.description || "")}</div>
          <div class="pill-row" style="margin-top:10px">
            <span class="badge grey">${row.exam?.durationMins} min</span>
            <span class="badge ${row.exam?.proctoringLevel === "high" ? "high" : "medium"}">${row.exam?.proctoringLevel}</span>
            <span class="badge ${done ? "teal" : "indigo"}">${done ? "submitted" : row.status.replace("_", " ")}</span>
          </div></div>
        ${done ? `<a class="btn btn-ghost btn-sm" href="#/results">View result</a>`
               : `<a class="btn btn-teal" href="#/check/${row.session.id}">Start system check</a>`}
      </div>`;
    }).join("")}</div>` : `<div class="empty">No exams assigned.</div>`}
  </div>`);
  app.replaceChildren(candidateShell("home", body, logout));
});

route(/^\/practice$/, async () => {
  const exams = (await api.get("/exams")).filter((e) => e.isPractice);
  const body = h(`<div>
    ${head("Practice", "Mock tests", "Unproctored practice runs to familiarize yourself with the format.")}
    <div class="grid">${exams.length ? exams.map((e) => `
      <div class="card card-pad spread">
        <div><div style="font-weight:600">${esc(e.title)}</div>
          <div class="muted" style="font-size:13px">${esc(e.description)}</div>
          <span class="badge teal" style="margin-top:8px">${e.durationMins} min · low proctoring</span></div>
        <button class="btn btn-teal btn-sm" data-start="${e.id}">Start practice</button>
      </div>`).join("") : `<div class="empty">No practice tests available.</div>`}
    </div>
  </div>`);
  body.querySelectorAll("[data-start]").forEach((b) => b.onclick = async () => {
    const data = await api.post(`/attempts/practice/${b.dataset.start}/start`, {});
    sessionStorage.setItem("practiceAttempt", JSON.stringify(data));
    location.hash = `/exam/practice/${data.attemptId}`;
  });
  app.replaceChildren(candidateShell("practice", body, logout));
});

route(/^\/notifications$/, async () => {
  const items = await api.get("/notifications");
  const body = h(`<div>
    ${head("Inbox", "Notifications", "Enrollment confirmations, reschedule alerts, and result releases.")}
    ${items.length ? items.map((n) => `
      <div class="card card-pad" style="margin-bottom:10px;${n.read ? "opacity:.7" : ""}">
        <div class="spread"><div><div style="font-weight:500">${esc(n.type)}</div>
          <div style="font-size:14px;margin-top:2px">${esc(n.message)}</div>
          <div class="muted" style="font-size:12px;margin-top:4px">${fmtDate(n.sentAt)}</div></div>
          ${!n.read ? `<button class="link" data-read="${n.id}">Mark read</button>` : ""}</div>
      </div>`).join("") : `<div class="empty">No notifications.</div>`}
  </div>`);
  body.querySelectorAll("[data-read]").forEach((b) => b.onclick = async () => {
    await api.patch(`/notifications/${b.dataset.read}/read`, {}); render();
  });
  app.replaceChildren(candidateShell("notif", body, logout));
});

// ==================================================================
// CANDIDATE — SYSTEM CHECK + IDENTITY
// ==================================================================
route(/^\/check\/(.+)$/, async (sessionId) => {
  const list = await api.get("/attempts/my-sessions");
  const row = list.find((r) => r.session.id === sessionId);
  if (!row) { toast("Session not found", true); location.hash = "/home"; return; }

  const body = h(`<div>
    ${head("Readiness", "System check", "Compatibility, identity, and environment verification before the clock starts.")}
    <div class="grid cols-2">
      <div>
        <div class="check-item"><div class="check-mark pending" id="m-cam">…</div><div><div style="font-weight:500">Camera</div><div class="muted" style="font-size:13px" id="d-cam">Checking…</div></div></div>
        <div class="check-item"><div class="check-mark pending" id="m-mic">…</div><div><div style="font-weight:500">Microphone</div><div class="muted" style="font-size:13px" id="d-mic">Checking…</div></div></div>
        <div class="check-item"><div class="check-mark pending" id="m-net">…</div><div><div style="font-weight:500">Connection</div><div class="muted" style="font-size:13px" id="d-net">Measuring…</div></div></div>
        <div class="check-item"><div class="check-mark pending" id="m-br">…</div><div><div style="font-weight:500">Browser</div><div class="muted" style="font-size:13px" id="d-br">Detecting…</div></div></div>
        ${row.exam?.settings?.requireIdentity ? `
        <div class="card card-pad" style="margin-top:14px"><h3 style="margin-bottom:10px">Identity verification</h3>
          <div class="field"><label>Government ID (photo)</label><input type="file" id="idfile" accept="image/*" /></div>
          <div class="field"><label>Live selfie</label><input type="file" id="selfie" accept="image/*" capture="user" /></div>
          <button class="btn btn-ghost btn-sm" id="verify-id">Verify identity</button>
          <div id="id-status" class="muted" style="font-size:13px;margin-top:8px"></div>
        </div>` : ""}
        ${row.exam?.settings?.requireEnvironmentScan ? `
        <div class="card card-pad" style="margin-top:14px"><h3 style="margin-bottom:10px">Environment scan</h3>
          <p class="muted" style="font-size:13px;margin-bottom:10px">Slowly pan your camera around your room.</p>
          <button class="btn btn-ghost btn-sm" id="env-scan">Complete room scan</button>
          <div id="env-status" class="muted" style="font-size:13px;margin-top:8px"></div>
        </div>` : ""}
      </div>
      <div class="card card-pad">
        <h3 style="margin-bottom:10px">Consent</h3>
        <div class="consent-box" role="region" aria-label="Monitoring consent">
          During <b>${esc(row.exam?.title)}</b> (${row.exam?.proctoringLevel} proctoring, ${row.exam?.proctorMode || "ai"} mode):
          <ul style="margin:10px 0 10px 18px">
            <li>Webcam and microphone for presence and audio monitoring.</li>
            <li>Tab switches, gaze direction, copy/paste events.</li>
            <li>VM and screen-recording detection.</li>
          </ul>
          Every event includes a plain-language reason. You can dispute any flag.
        </div>
        <label class="row" style="margin-top:14px;font-size:14px"><input type="checkbox" id="consent" style="width:18px" /> I consent to monitoring.</label>
        <button class="btn btn-teal" id="begin" style="width:100%;margin-top:16px" disabled>Begin exam</button>
      </div>
    </div>
  </div>`);
  app.replaceChildren(candidateShell("home", body, logout));

  let identityOk = !row.exam?.settings?.requireIdentity;
  let envOk = !row.exam?.settings?.requireEnvironmentScan;
  const set = (key, pass, detail) => {
    const mk = body.querySelector(`#m-${key}`); const d = body.querySelector(`#d-${key}`);
    mk.className = `check-mark ${pass ? "pass" : "fail"}`; mk.textContent = pass ? "✓" : "✕"; d.textContent = detail;
  };

  navigator.mediaDevices?.getUserMedia({ video: true, audio: true }).then((s) => {
    set("cam", true, "Camera working"); set("mic", true, "Microphone working");
    s.getTracks().forEach((t) => t.stop());
  }).catch(() => { set("cam", false, "Allow camera"); set("mic", false, "Allow microphone"); });

  const conn = navigator.connection;
  set("net", true, conn ? `~${conn.downlink || "?"} Mbps` : "Active");
  set("br", true, navigator.userAgent.split(") ").pop() || "OK");

  const consent = body.querySelector("#consent");
  const begin = body.querySelector("#begin");
  const updateBegin = () => { begin.disabled = !(consent.checked && identityOk && envOk); };
  consent.onchange = updateBegin;

  body.querySelector("#verify-id")?.addEventListener("click", async () => {
    const idFile = body.querySelector("#idfile").files[0];
    const selfie = body.querySelector("#selfie").files[0];
    const toB64 = (f) => new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(f); });
    const r = await api.post("/identity/verify", {
      attemptId: "precheck",
      idDocument: idFile ? await toB64(idFile) : "demo-id",
      selfie: selfie ? await toB64(selfie) : "demo-selfie"
    });
    body.querySelector("#id-status").textContent = r.message;
    identityOk = r.status === "verified";
    updateBegin();
  });

  body.querySelector("#env-scan")?.addEventListener("click", async () => {
    const r = await api.post("/identity/environment-scan", { attemptId: "precheck", scanData: [1, 2, 3, 4] });
    body.querySelector("#env-status").textContent = r.message;
    envOk = r.status === "verified";
    updateBegin();
  });

  begin.onclick = () => {
    sessionStorage.setItem(`precheck:${sessionId}`, JSON.stringify({
      identityVerified: identityOk, environmentScanned: envOk
    }));
    location.hash = `/exam/${sessionId}`;
  };
});

// ==================================================================
// CANDIDATE — EXAM RUNNER
// ==================================================================
let engine = null;
let examUnsub = null;
route(/^\/exam\/(?:practice\/)?(.+)$/, async (idOrSession) => {
  examUnsub?.();
  const isPractice = location.hash.includes("/practice/");
  let data;
  if (isPractice) {
    data = JSON.parse(sessionStorage.getItem("practiceAttempt") || "{}");
    if (!data.attemptId) { location.hash = "/practice"; return; }
  } else {
    const precheck = (() => { try { return JSON.parse(sessionStorage.getItem(`precheck:${idOrSession}`) || "{}"); } catch { return {}; } })();
    data = await api.post(`/attempts/sessions/${idOrSession}/start`, { precheck });
    sessionStorage.removeItem(`precheck:${idOrSession}`);
  }

  const answers = { ...data.savedAnswers };
  let currentSection = data.currentSection || 0;
  const sections = data.sections || [];
  const allQuestions = data.questions;
  let paused = false;
  let terminated = false;

  const getRemaining = () => {
    if (data.endsAt) return Math.max(0, Math.floor((new Date(data.endsAt) - Date.now()) / 1000));
    return (data.durationMins || 60) * 60;
  };

  const renderQuestions = () => {
    const qs = filterBySection(allQuestions, sections, currentSection);
    const secLabel = sections[currentSection] ? ` · ${sections[currentSection].title}` : "";
    return qs.map((q, i) => `
      <div class="card card-pad q-card" role="group">
        <div class="q-num">Q${i + 1}${secLabel} · ${typeBadge(q.type)} · ${q.points} pt</div>
        <div class="q-prompt">${esc(q.prompt)}</div>
        ${questionInput(q, answers)}
      </div>`).join("");
  };

  const el = h(`
    <div class="runner" role="main">
      <div id="pause-overlay" class="pause-overlay" hidden>
        <div class="card card-pad"><h2>Exam paused</h2><p class="muted" id="pause-msg">A proctor has paused your exam.</p>
        <button class="btn btn-teal" id="resume-btn" style="margin-top:12px">Resume when ready</button></div>
      </div>
      <div id="term-overlay" class="pause-overlay" hidden>
        <div class="card card-pad"><h2 style="color:var(--coral)">Attempt terminated</h2>
        <p class="muted">Your session was ended by a proctor.</p></div>
      </div>
      <div class="runner-main">
        <div class="runner-bar">
          <div><div class="q-num">${esc(data.examTitle)}</div>
            <div class="muted" style="font-size:13px">${allQuestions.length} questions · server-timed · auto-saved</div></div>
          <div class="right"><div class="timer" id="timer" aria-live="polite">--:--</div></div>
        </div>
        ${sections.length > 1 ? `<div class="pill-row" style="margin-bottom:14px" id="sec-nav">
          ${sections.map((s, i) => `<button class="btn btn-ghost btn-sm ${i === currentSection ? "active-sec" : ""}" data-sec="${i}">${esc(s.title)}</button>`).join("")}
        </div>` : ""}
        <div id="questions">${renderQuestions()}</div>
        <button class="btn btn-teal" id="submit" style="width:100%;padding:14px;margin-top:8px">Submit exam</button>
      </div>
      <aside class="runner-side">
        <div class="cam-wrap"><video id="cam" muted playsinline></video><div class="cam-status" id="camstat">monitoring</div></div>
        <div class="monitor-note">${isPractice ? "Practice — low proctoring." : `${data.proctoringLevel} · ${data.proctorMode || "ai"} · live proctor link`}</div>
        <div class="monitor-note mono" id="events" style="font-size:11px"></div>
      </aside>
    </div>`);
  app.replaceChildren(el);

  const wireAnswers = () => {
    el.querySelectorAll("input[type=radio], input[type=checkbox]").forEach((inp) => inp.onchange = () => {
      if (paused || terminated) return;
      const qid = inp.name.slice(2);
      if (inp.type === "radio") {
        answers[qid] = Number(inp.value);
        inp.closest(".q-card").querySelectorAll(".opt").forEach((o) => o.classList.remove("picked"));
        inp.closest(".opt").classList.add("picked");
      } else {
        const set = new Set(answers[qid] || []);
        inp.checked ? set.add(Number(inp.value)) : set.delete(Number(inp.value));
        answers[qid] = [...set];
        inp.closest(".opt").classList.toggle("picked", inp.checked);
      }
      queueSave();
    });
    el.querySelectorAll("[data-sub], [data-code]").forEach((t) => t.oninput = () => {
      if (!paused && !terminated) { answers[t.dataset.sub || t.dataset.code] = t.value; queueSave(); }
    });
    el.querySelectorAll("[data-file]").forEach((inp) => inp.onchange = () => {
      const f = inp.files[0];
      if (f) { answers[inp.dataset.file] = f.name; queueSave(); }
    });
  };

  let saveTimer;
  const queueSave = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      try { await api.patch(`/attempts/${data.attemptId}/answers`, { answers, currentSection }); } catch {}
    }, 800);
  };

  wireAnswers();

  el.querySelectorAll("[data-sec]").forEach((b) => b.onclick = () => {
    currentSection = Number(b.dataset.sec);
    el.querySelector("#questions").innerHTML = renderQuestions();
    el.querySelectorAll("[data-sec]").forEach((x) => x.classList.toggle("active-sec", Number(x.dataset.sec) === currentSection));
    wireAnswers();
    queueSave();
  });

  if (data.rulebook?.lockdown && !isPractice) el.requestFullscreen?.().catch(() => {});

  const eventsEl = el.querySelector("#events");
  const pushEvent = (txt) => { eventsEl.innerHTML = `→ ${esc(txt)}<br>` + eventsEl.innerHTML.split("<br>").slice(0, 5).join("<br>"); };

  const handleProctor = (payload) => {
    if (payload.action === "warn") showNudge(payload.message || "Proctor warning");
    if (payload.action === "pause") {
      paused = true;
      el.querySelector("#pause-overlay").hidden = false;
      el.querySelector("#pause-msg").textContent = payload.message || "Exam paused by proctor.";
    }
    if (payload.action === "terminate") {
      terminated = true;
      el.querySelector("#term-overlay").hidden = false;
      engine?.stop();
    }
    if (payload.action === "resume") {
      paused = false;
      el.querySelector("#pause-overlay").hidden = true;
    }
  };

  el.querySelector("#resume-btn").onclick = async () => {
    try {
      await api.post(`/attempts/${data.attemptId}/resume`, {});
      paused = false;
      el.querySelector("#pause-overlay").hidden = true;
    } catch (e) { toast(e.message, true); }
  };

  examUnsub = subscribeAttempt(data.attemptId, { proctor_action: handleProctor });

  if (!isPractice) {
    engine = new ProctorEngine(data.attemptId, {
      level: data.proctoringLevel, mode: data.proctorMode || "ai",
      onNudge: (msg) => showNudge(msg), onFlag: ({ detail }) => pushEvent(detail)
    });
    engine.start(el.querySelector("#cam")).then((stream) => {
      if (!stream && data.proctoringLevel !== "low") {
        el.querySelector("#camstat").textContent = "camera off";
        el.querySelector("#camstat").classList.add("off");
      }
    });
  }

  const timerEl = el.querySelector("#timer");
  const tick = async () => {
    const remaining = getRemaining();
    const m = Math.floor(remaining / 60), s = remaining % 60;
    timerEl.textContent = `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
    timerEl.classList.toggle("warn", remaining <= 60);
    if (remaining <= 0) { clearInterval(timerInt); await doSubmit(true); return; }
    if (!paused && !terminated && !isPractice && remaining % 30 === 0) {
      try {
        const st = await api.get(`/attempts/${data.attemptId}/status`);
        if (st.status === "paused") handleProctor({ action: "pause", message: st.proctorMessage });
        if (st.status === "terminated") handleProctor({ action: "terminate" });
        if (st.endsAt) data.endsAt = st.endsAt;
      } catch { /* ignore */ }
    }
  };
  tick();
  const timerInt = setInterval(tick, 1000);

  async function doSubmit(auto = false) {
    if (terminated) return;
    if (!auto && !confirm("Submit? You can't change answers after this.")) return;
    clearInterval(timerInt);
    examUnsub?.();
    try { await api.patch(`/attempts/${data.attemptId}/answers`, { answers }); } catch {}
    engine?.stop(); document.exitFullscreen?.().catch(() => {});
    try {
      const res = await api.post(`/attempts/${data.attemptId}/submit`, {});
      sessionStorage.setItem("lastSubmit", JSON.stringify(res));
      location.hash = isPractice ? "/practice" : "/results";
      if (isPractice) toast(`Practice complete: ${res.provisionalScore}/${res.max}`);
    } catch (e) { toast(e.message, true); }
  }
  el.querySelector("#submit").onclick = () => doSubmit(false);
});

function showNudge(msg) {
  document.querySelector(".nudge")?.remove();
  const n = h(`<div class="nudge" role="alert">⚠ ${esc(msg)}</div>`);
  document.body.appendChild(n);
  setTimeout(() => n.remove(), 3500);
}

// ==================================================================
// CANDIDATE — RESULTS
// ==================================================================
route(/^\/results$/, async () => {
  const results = await api.get("/results/mine");
  const last = (() => { try { return JSON.parse(sessionStorage.getItem("lastSubmit")); } catch { return null; } })();
  sessionStorage.removeItem("lastSubmit");

  const body = h(`<div>
    ${head("Results", "Your results", "Scores, percentiles, and always-visible integrity reports.")}
    ${last ? `<div class="card card-pad" style="margin-bottom:20px;border-left:3px solid var(--teal)">
      <div class="spread"><div><div style="font-weight:600">Submitted</div>
        <div class="muted" style="font-size:13px">${last.provisionalScore != null ? `Score ${last.provisionalScore}/${last.max}` : "Pending review"} · integrity ${last.integrityScore}</div></div>
        <span class="badge teal">${last.flags} flags</span></div></div>` : ""}
    ${results.length ? `<div class="grid">${results.map((r) => `
      <div class="card card-pad">
        <div class="spread"><div><div style="font-weight:600">${esc(r.examTitle)}</div>
          <div class="muted" style="font-size:13px">${r.status === "published" ? `Score ${r.score}/${r.max}${r.percentile != null ? ` · ${r.percentile}th percentile` : ""}` : "Pending review"}</div></div>
          <div class="right">${r.integrityScore != null ? `<span class="badge teal">integrity ${r.integrityScore}</span>` : ""}
            <div style="margin-top:8px"><button class="link" data-report="${r.attemptId}">Integrity report →</button></div></div>
        </div>
        <div class="report" data-for="${r.attemptId}" style="margin-top:14px;display:none"></div>
      </div>`).join("")}</div>` : `<div class="empty">No results yet.</div>`}
  </div>`);
  app.replaceChildren(candidateShell("results", body, logout));

  body.querySelectorAll("[data-report]").forEach((b) => b.onclick = async () => {
    const wrap = body.querySelector(`.report[data-for="${b.dataset.report}"]`);
    if (wrap.style.display === "block") { wrap.style.display = "none"; return; }
    const incidents = await api.get(`/proctoring/attempts/${b.dataset.report}/incidents`);
    wrap.style.display = "block";
    wrap.innerHTML = incidents.length
      ? timeline("What we recorded", incidents) + incidents.filter((i) => !i.disputed).map((i) =>
          `<button class="link" data-dispute="${i.id}" style="font-size:12px;margin-right:12px">Dispute "${esc(i.reason)}"</button>`).join("")
      : `<div class="consent-box">No integrity events recorded.</div>`;
    wrap.querySelectorAll("[data-dispute]").forEach((db) => db.onclick = () => openDispute(db.dataset.dispute));
  });
});

function openDispute(incidentId) {
  const m = modal(`
    <h3>Dispute this flag</h3>
    <p class="muted" style="font-size:13px;margin-bottom:12px">Goes to a human reviewer, not an algorithm.</p>
    <div class="field"><textarea name="note" placeholder="What happened?"></textarea></div>
    <div class="row" style="justify-content:flex-end"><button class="btn btn-ghost btn-sm" data-close>Cancel</button><button class="btn btn-teal btn-sm" id="save">Submit</button></div>`);
  m.querySelector("#save").onclick = async () => {
    await api.post(`/compliance/appeals`, { incidentId, note: m.querySelector("[name=note]").value });
    closeModal(); toast("Appeal submitted"); render();
  };
}

render();
