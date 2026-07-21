// Additional admin pages for the full product surface area.
import { api, toast, auth } from "./api.js";
import { closeAllStreams } from "./realtime.js";
import { adminShell, head, timeline, modal, closeModal, h, esc, fmtDate, typeBadge } from "./ui.js";

export function registerAdminRoutes(route) {
  route(/^\/admin\/question-bank$/, async (app, render) => {
    const [items, tags] = await Promise.all([api.get("/question-bank"), api.get("/question-bank/tags")]);
    const body = h(`<div>
      ${head("Authoring", "Question bank", "Reusable questions tagged by skill, topic, and difficulty. Import into any exam.")}
      <div class="spread" style="margin-bottom:16px"><h3>Bank (${items.length})</h3><button class="btn btn-teal btn-sm" id="add">+ Add to bank</button></div>
      <div class="pill-row" style="margin-bottom:14px">${tags.skills.map((s) => `<span class="badge grey">${esc(s)}</span>`).join("")}</div>
      <div class="grid">${items.map((q) => `
        <div class="card card-pad">
          <div class="spread"><span class="q-num">${typeBadge(q.type)} · ${q.points} pt · ${esc(q.language)}</span>
            <span class="pill-row"><span class="badge grey">${esc(q.skill)}</span><span class="badge grey">${esc(q.topic)}</span><span class="badge grey">${q.difficulty}</span></span></div>
          <div style="margin:10px 0;font-size:15px">${esc(q.prompt)}</div>
        </div>`).join("") || `<div class="empty">Bank is empty.</div>`}
      </div></div>`);
    body.querySelector("#add").onclick = () => openBankModal(render);
    app.replaceChildren(adminShell("bank", body, logout));
  });

  route(/^\/admin\/grading$/, async (app) => {
    const queue = await api.get("/grading/queue");
    const body = h(`<div>
      ${head("Evaluation", "Grading queue", "Manual and rubric-based grading for subjective, coding, and file answers.")}
      ${queue.length ? queue.map((t) => `
        <div class="card card-pad" style="margin-bottom:12px">
          <div class="spread"><div><div style="font-weight:500">${esc(t.candidate?.name || "—")}</div>
            <div class="muted" style="font-size:13px">${esc(t.question?.prompt?.slice(0, 80) || "")}…</div></div>
            <button class="btn btn-teal btn-sm" data-grade="${t.id}">Grade</button></div>
        </div>`).join("") : `<div class="empty">No pending grading tasks.</div>`}
    </div>`);
    body.querySelectorAll("[data-grade]").forEach((b) => b.onclick = () => openGradeModal(b.dataset.grade, () => location.reload()));
    app.replaceChildren(adminShell("grading", body, logout));
  });

  route(/^\/admin\/proctor-queue$/, async (app, render) => {
    const queue = await api.get("/proctoring/queue");
    const body = h(`<div>
      ${head("Proctoring", "Human review queue", "Hybrid mode flags awaiting proctor review.")}
      ${queue.length ? queue.map((q) => `
        <div class="card card-pad" style="margin-bottom:12px">
          <div class="spread">
            <div><div style="font-weight:500">${esc(q.candidate?.name || "—")}</div>
              <div class="muted" style="font-size:13px">${esc(q.incident?.reason || "")} — ${esc(q.incident?.detail || "")}</div></div>
            <div class="row">
              <button class="btn btn-ghost btn-sm" data-dismiss="${q.id}">Dismiss</button>
              <button class="btn btn-coral btn-sm" data-uphold="${q.id}">Uphold</button>
            </div>
          </div>
        </div>`).join("") : `<div class="empty">Queue is empty — no flags pending review.</div>`}
    </div>`);
    body.querySelectorAll("[data-dismiss]").forEach((b) => b.onclick = async () => {
      await api.post(`/proctoring/queue/${b.dataset.dismiss}/review`, { decision: "dismiss", note: "Reviewed — no violation" });
      toast("Flag dismissed"); render();
    });
    body.querySelectorAll("[data-uphold]").forEach((b) => b.onclick = async () => {
      await api.post(`/proctoring/queue/${b.dataset.uphold}/review`, { decision: "uphold", note: "Violation confirmed" });
      toast("Flag upheld"); render();
    });
    app.replaceChildren(adminShell("pqueue", body, logout));
  });

  route(/^\/admin\/compliance$/, async (app) => {
    const [appeals, audit] = await Promise.all([api.get("/compliance/appeals"), api.get("/compliance/audit?limit=30")]);
    const body = h(`<div>
      ${head("Integrity", "Compliance & appeals", "Audit trails, dispute resolution, and data retention controls.")}
      <div class="grid cols-2" style="margin-bottom:20px">
        <div class="card card-pad"><h3 style="margin-bottom:12px">Open appeals (${appeals.filter((a) => a.status === "open").length})</h3>
          ${appeals.slice(0, 5).map((a) => `
            <div style="padding:10px 0;border-bottom:1px solid var(--line)">
              <div style="font-weight:500">${esc(a.candidate?.name || "—")}</div>
              <div class="muted" style="font-size:13px">${esc(a.incident?.reason || "")} — "${esc(a.note?.slice(0, 60) || "")}"</div>
              ${a.status === "open" ? `<button class="link" style="font-size:12px;margin-top:4px" data-resolve="${a.id}">Dismiss flag</button>` : `<span class="badge grey">${a.status}</span>`}
            </div>`).join("") || `<div class="muted">No appeals.</div>`}
        </div>
        <div class="card card-pad"><h3 style="margin-bottom:12px">Audit trail</h3>
          <div style="max-height:300px;overflow-y:auto;font-size:13px">
            ${audit.map((l) => `<div style="padding:6px 0;border-bottom:1px solid var(--line)">
              <span class="mono" style="font-size:11px;color:var(--text-2)">${fmtDate(l.at)}</span>
              <span style="margin-left:8px">${esc(l.actor?.name || "system")}</span> → ${esc(l.action)} ${esc(l.entity)}
            </div>`).join("")}
          </div>
          <button class="btn btn-ghost btn-sm" style="margin-top:12px" id="purge">Run retention purge</button>
        </div>
      </div>
    </div>`);
    body.querySelector("#purge").onclick = async () => {
      const r = await api.post("/compliance/retention/purge", {});
      toast(`Purged ${r.purged} evidence records older than ${r.retentionDays} days`);
    };
    body.querySelectorAll("[data-resolve]").forEach((b) => b.onclick = async () => {
      await api.post(`/compliance/appeals/${b.dataset.resolve}/resolve`, { status: "dismissed_flag", resolution: "Appeal accepted — flag removed" });
      toast("Appeal resolved"); location.reload();
    });
    app.replaceChildren(adminShell("compliance", body, logout));
  });

  route(/^\/admin\/analytics$/, async (app) => {
    const [ov, exams] = await Promise.all([api.get("/results/analytics/overview"), api.get("/exams")]);
    const body = h(`<div>
      ${head("Reporting", "Analytics", "Real-time concurrency, score distributions, and item-level analysis.")}
      <div class="grid cols-4" style="margin-bottom:20px">
        <div class="card stat"><div class="k">In progress</div><div class="v">${ov.attemptsInProgress}</div></div>
        <div class="card stat"><div class="k">Grading queue</div><div class="v">${ov.gradingQueue}</div></div>
        <div class="card stat"><div class="k">Proctor queue</div><div class="v">${ov.proctorQueue}</div></div>
        <div class="card stat"><div class="k">Active sessions</div><div class="v">${ov.concurrency?.activeAttempts || 0}</div></div>
      </div>
      <h3 style="margin-bottom:12px">Item analysis by exam</h3>
      <div class="grid">${(await Promise.all(exams.map(async (e) => {
        const items = await api.get(`/results/analytics/exams/${e.id}/items`);
        const hard = items.items.filter((i) => i.difficultyLabel === "hard").length;
        return `<div class="card card-pad"><div style="font-weight:500">${esc(e.title)}</div>
          <div class="muted" style="font-size:13px;margin-top:4px">${items.attempts} attempts · ${items.items.length} items · ${hard} hard items</div></div>`;
      }))).join("")}</div>
    </div>`);
    app.replaceChildren(adminShell("analytics", body, logout));
  });

  route(/^\/admin\/integrations$/, async (app) => {
    const [hooks, sso, apiInfo] = await Promise.all([
      api.get("/integrations/webhooks"), api.get("/integrations/sso"),
      api.get("/integrations/api-info")
    ]);
    const body = h(`<div>
      ${head("Integrations", "SSO & webhooks", "Connect identity providers and downstream systems (LMS, HRMS, ATS).")}
      <div class="grid cols-2">
        <div class="card card-pad"><h3>Webhooks (${hooks.length})</h3>
          <div class="muted" style="font-size:13px;margin:8px 0">${hooks.map((w) => esc(w.url)).join("<br>") || "None configured"}</div>
          <button class="btn btn-teal btn-sm" id="addhook">+ Add webhook</button></div>
        <div class="card card-pad"><h3>SSO</h3>
          <div class="muted" style="font-size:13px">${sso.configured ? `Provider: ${esc(sso.config?.provider)}` : "Not configured"}</div>
          <button class="btn btn-ghost btn-sm" style="margin-top:8px" id="sso">Configure OIDC</button></div>
        <div class="card card-pad"><h3>Candidate sync</h3>
          <div class="muted" style="font-size:13px">Push candidates from LMS/HRMS via <span class="mono">POST /api/integrations/sync/candidates</span></div></div>
        <div class="card card-pad"><h3>API</h3>
          <div class="mono" style="font-size:12px">${esc(apiInfo.version)} · ${apiInfo.events.length} webhook events</div></div>
      </div>
    </div>`);
    body.querySelector("#addhook").onclick = async () => {
      await api.post("/integrations/webhooks", { url: "https://your-app.com/hooks/invigil" });
      toast("Webhook added"); location.reload();
    };
    body.querySelector("#sso").onclick = async () => {
      await api.post("/integrations/sso", { provider: "oidc", clientId: "invigil-client", issuer: "https://idp.example.com", enabled: true });
      toast("SSO configured"); location.reload();
    };
    app.replaceChildren(adminShell("integrations", body, logout));
  });

  route(/^\/admin\/settings$/, async (app, render) => {
    const org = await api.get("/organizations/current");
    const body = h(`<div>
      ${head("Governance", "Organization settings", "Multi-tenant config, white-labeling, and data retention.")}
      <div class="card card-pad" style="max-width:560px">
        <div class="field"><label>Organization</label><input id="name" value="${esc(org?.name || "")}" /></div>
        <div class="field"><label>Plan</label><input id="plan" value="${esc(org?.plan || "enterprise")}" /></div>
        <div class="field"><label>Data retention (days)</label><input id="retention" type="number" value="${org?.retentionDays || 90}" /></div>
        <div class="field"><label>Brand color</label><input id="color" value="${esc(org?.whiteLabel?.primaryColor || "#0E9F8E")}" /></div>
        <div class="field"><label>Brand name (white-label)</label><input id="brand" value="${esc(org?.whiteLabel?.brandName || "")}" /></div>
        <button class="btn btn-teal" id="save">Save settings</button>
      </div>
    </div>`);
    body.querySelector("#save").onclick = async () => {
      await api.patch(`/organizations/${org.id}`, {
        name: body.querySelector("#name").value,
        plan: body.querySelector("#plan").value,
        retentionDays: body.querySelector("#retention").value,
        whiteLabel: { ...org.whiteLabel, primaryColor: body.querySelector("#color").value, brandName: body.querySelector("#brand").value }
      });
      toast("Settings saved"); render();
    };
    app.replaceChildren(adminShell("settings", body, logout));
  });
}

function logout() { closeAllStreams(); auth.clear(); location.hash = "/login"; }

function openBankModal(render) {
  const m = modal(`
    <h3 style="margin-bottom:16px">Add to question bank</h3>
    <div class="field"><label>Type</label><select name="type">
      <option value="mcq">MCQ</option><option value="multi">Multi</option><option value="subjective">Written</option>
      <option value="coding">Coding</option><option value="video_response">Video</option><option value="file_upload">File</option>
    </select></div>
    <div class="field"><label>Prompt</label><textarea name="prompt"></textarea></div>
    <div class="grid cols-3">
      <div class="field"><label>Skill</label><input name="skill" value="General" /></div>
      <div class="field"><label>Topic</label><input name="topic" value="General" /></div>
      <div class="field"><label>Language</label><select name="language"><option value="en">English</option><option value="hi">Hindi</option></select></div>
    </div>
    <div class="row" style="justify-content:flex-end"><button class="btn btn-ghost btn-sm" data-close>Cancel</button><button class="btn btn-teal btn-sm" id="save">Add</button></div>`);
  m.querySelector("#save").onclick = async () => {
    const f = (s) => m.querySelector(s);
    await api.post("/question-bank", {
      type: f("[name=type]").value, prompt: f("[name=prompt]").value,
      skill: f("[name=skill]").value, topic: f("[name=topic]").value, language: f("[name=language]").value
    });
    closeModal(); toast("Added to bank"); render();
  };
}

function openGradeModal(taskId, cb) {
  const m = modal(`
    <h3 style="margin-bottom:12px">Grade answer</h3>
    <div class="field"><label>Score</label><input name="score" type="number" value="0" /></div>
    <div class="field"><label>Feedback</label><textarea name="feedback" placeholder="Feedback for candidate"></textarea></div>
    <button class="btn btn-ghost btn-sm" id="ai">AI assist</button>
    <div id="aiout" class="muted" style="font-size:13px;margin:8px 0"></div>
    <div class="row" style="justify-content:flex-end"><button class="btn btn-ghost btn-sm" data-close>Cancel</button><button class="btn btn-teal btn-sm" id="save">Submit grade</button></div>`);
  m.querySelector("#ai").onclick = async () => {
    const r = await api.post("/grading/ai-assist", { answer: "sample answer text", questionType: "subjective" });
    m.querySelector("#aiout").textContent = `Plagiarism: ${r.plagiarismRisk} · Suggested: ${r.suggestedScorePct}% — ${r.feedback}`;
  };
  m.querySelector("#save").onclick = async () => {
    await api.post(`/grading/tasks/${taskId}/grade`, {
      score: m.querySelector("[name=score]").value,
      feedback: m.querySelector("[name=feedback]").value
    });
    closeModal(); toast("Graded"); cb();
  };
}
