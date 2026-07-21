import { auth } from "./api.js";

export const isAdmin = () => ["admin", "author", "proctor", "reviewer"].includes(auth.user?.role);
export const fmtTime = (iso) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
export const fmtDate = (iso) => new Date(iso).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

const NAV = {
  admin: [
    ["Operate", [["/admin", "Dashboard", "dash"], ["/admin/exams", "Exams", "exams"], ["/admin/question-bank", "Question bank", "bank"], ["/admin/sessions", "Sessions", "sessions"]]],
    ["Review", [["/admin/grading", "Grading queue", "grading"], ["/admin/proctor-queue", "Proctor queue", "pqueue"], ["/admin/compliance", "Compliance", "compliance"]]],
    ["Platform", [["/admin/analytics", "Analytics", "analytics"], ["/admin/integrations", "Integrations", "integrations"], ["/admin/settings", "Settings", "settings"]]]
  ],
  author: [
    ["Authoring", [["/admin/exams", "Exams", "exams"], ["/admin/question-bank", "Question bank", "bank"], ["/admin/sessions", "Sessions", "sessions"]]],
    ["Review", [["/admin/grading", "Grading queue", "grading"], ["/admin/analytics", "Analytics", "analytics"]]]
  ],
  proctor: [
    ["Live", [["/admin", "Dashboard", "dash"], ["/admin/sessions", "Sessions", "sessions"], ["/admin/proctor-queue", "Proctor queue", "pqueue"]]],
    ["Review", [["/admin/compliance", "Compliance", "compliance"]]]
  ],
  reviewer: [
    ["Review", [["/admin/grading", "Grading queue", "grading"], ["/admin/compliance", "Compliance", "compliance"], ["/admin/analytics", "Analytics", "analytics"]]]
  ]
};

export function adminShell(active, bodyEl, onLogout) {
  const u = auth.user;
  const role = u.role === "admin" ? "admin" : NAV[u.role] ? u.role : "admin";
  const sections = NAV[role] || NAV.admin;
  const nav = (href, label, key) =>
    `<a class="nav-item ${active === key ? "active" : ""}" href="#${href}"><span class="nav-dot"></span>${label}</a>`;

  const shell = h(`
    <div class="shell">
      <aside class="side">
        <div class="brand"><div class="brand-mark"></div><div class="brand-name" id="brand-name">Invig<span>i</span>l</div></div>
        ${sections.map(([label, items]) => `
          <div class="nav-label">${label}</div>
          ${items.map(([href, text, key]) => nav(href, text, key)).join("")}
        `).join("")}
        <div class="side-foot">
          <div class="side-user">${esc(u.name)}</div>
          <div class="side-role">${esc(u.role)}</div>
          <button id="logout">Sign out</button>
        </div>
      </aside>
      <main class="main"></main>
    </div>`);
  shell.querySelector(".main").appendChild(bodyEl);
  shell.querySelector("#logout").onclick = onLogout;
  applyOrgTheme();
  return shell;
}

export async function applyOrgTheme() {
  try {
    const org = await (await fetch("/api/organizations/current", {
      headers: { Authorization: `Bearer ${localStorage.getItem("invigil_token")}` }
    })).json();
    if (org?.whiteLabel?.primaryColor)
      document.documentElement.style.setProperty("--teal", org.whiteLabel.primaryColor);
    if (org?.whiteLabel?.brandName) {
      const el = document.getElementById("brand-name");
      if (el) el.innerHTML = esc(org.whiteLabel.brandName);
    }
  } catch { /* default theme */ }
}

export function candidateShell(active, bodyEl, onLogout) {
  const u = auth.user;
  const nav = (href, label, key) =>
    `<a class="nav-item ${active === key ? "active" : ""}" href="#${href}"><span class="nav-dot"></span>${label}${key === "notif" ? ' <span id="notif-badge" class="badge high" style="display:none;margin-left:4px">0</span>' : ""}</a>`;
  const shell = h(`
    <div class="shell">
      <aside class="side">
        <div class="brand"><div class="brand-mark"></div><div class="brand-name" id="brand-name">Invig<span>i</span>l</div></div>
        <div class="nav-label">Your exams</div>
        ${nav("/home", "Upcoming", "home")}
        ${nav("/practice", "Practice tests", "practice")}
        ${nav("/results", "Results", "results")}
        ${nav("/notifications", "Notifications", "notif")}
        <div class="side-foot">
          <div class="side-user">${esc(u.name)}</div>
          <div class="side-role">Candidate</div>
          <button id="logout">Sign out</button>
        </div>
      </aside>
      <main class="main"></main>
    </div>`);
  shell.querySelector(".main").appendChild(bodyEl);
  shell.querySelector("#logout").onclick = onLogout;
  applyOrgTheme();
  return shell;
}

export const head = (eyebrow, title, sub) => `
  <div class="page-head">
    <div class="eyebrow">${eyebrow}</div>
    <h1>${esc(title)}</h1>
    ${sub ? `<p>${esc(sub)}</p>` : ""}
  </div>`;

export function timelineRow(i) {
  return `<div class="tl-row">
    <span class="tl-time">${fmtTime(i.at)}</span>
    <span class="dot-sev ${i.severity}"></span>
    <span>
      <div class="tl-reason">${esc(i.reason)}</div>
      ${i.detail ? `<div class="tl-detail">${esc(i.detail)}</div>` : ""}
      ${i.evidence ? `<div class="tl-detail">📷 evidence captured</div>` : ""}
      ${i.disputed ? `<div class="tl-disputed">⚑ disputed — "${esc(i.disputeNote)}"</div>` : ""}
    </span>
    <span class="tl-sev ${i.severity}">${i.severity}</span>
  </div>`;
}

export function timeline(title, incidents, { live = false } = {}) {
  const rows = incidents.length
    ? incidents.map(timelineRow).join("")
    : `<div class="tl-empty">No integrity events recorded.</div>`;
  return `<div class="timeline">
    <div class="timeline-head"><span class="t">${esc(title)}</span>
      ${live ? `<span class="live">Live</span>` : ""}</div>
    <div class="tl-feed">${rows}</div>
  </div>`;
}

export function modal(inner) {
  const back = h(`<div class="modal-back"><div class="card card-pad modal-box">${inner}</div></div>`);
  back.addEventListener("click", (e) => { if (e.target === back || e.target.hasAttribute("data-close")) closeModal(); });
  document.body.appendChild(back);
  back.id = "modal";
  return back;
}
export function closeModal() { document.getElementById("modal")?.remove(); }

export function h(html) {
  const t = document.createElement("template");
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export const typeBadge = (t) => ({
  mcq: "Single choice", multi: "Multi select", subjective: "Written",
  coding: "Coding", video_response: "Video", file_upload: "File upload"
}[t] || t);

export function questionInput(q, answers, escFn = esc) {
  const ans = answers[q.id];
  if (q.type === "subjective") {
    return `<textarea data-sub="${q.id}" aria-label="Answer" placeholder="Type your answer…">${escFn(ans || "")}</textarea>`;
  }
  if (q.type === "coding") {
    return `<textarea data-code="${q.id}" class="code-area mono" aria-label="Code answer">${escFn(ans || q.codeTemplate || "")}</textarea>`;
  }
  if (q.type === "video_response") {
    return `<div class="field"><textarea data-sub="${q.id}" placeholder="Video response notes or URL…">${escFn(ans || "")}</textarea></div>`;
  }
  if (q.type === "file_upload") {
    return `<div class="field"><input type="file" data-file="${q.id}" aria-label="Upload file" />
      ${ans ? `<div class="muted" style="font-size:12px;margin-top:6px">${escFn(ans)}</div>` : ""}</div>`;
  }
  const type = q.type === "multi" ? "checkbox" : "radio";
  return q.options.map((o, oi) => {
    const checked = q.type === "multi" ? (ans || []).includes(oi) : Number(ans) === oi;
    return `<label class="opt ${checked ? "picked" : ""}">
      <input type="${type}" name="q-${q.id}" value="${oi}" ${checked ? "checked" : ""} />
      <span>${escFn(o)}</span></label>`;
  }).join("");
}

export function filterBySection(questions, sections, sectionIdx) {
  if (!sections?.length) return questions;
  const sec = sections[sectionIdx];
  if (!sec) return questions;
  const filtered = questions.filter((q) => q.sectionId === sec.id);
  return filtered.length ? filtered : questions;
}
