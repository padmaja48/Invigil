#!/usr/bin/env node
/**
 * End-to-end smoke tests for Invigil enterprise API + web routes.
 * Usage: node scripts/smoke-test.mjs [--api-only]
 */
const API = process.env.API_URL || 'http://localhost:4000';
const WEB = process.env.WEB_URL || 'http://localhost:3000';

const ACCOUNTS = {
  admin: { email: 'admin@invigil.dev', password: 'admin1234' },
  trainer: { email: 'trainer@invigil.dev', password: 'admin1234' },
  invigilator: { email: 'invigilator@invigil.dev', password: 'admin1234' },
  evaluator: { email: 'evaluator@invigil.dev', password: 'admin1234' },
  observer: { email: 'observer@invigil.dev', password: 'admin1234' },
  candidate: { email: 'priya@example.com', password: 'Candidate@123' },
  candidate2: { email: 'arjun@example.com', password: 'Candidate@123' },
  waiting: { email: 'sara@example.com', password: 'Candidate@123' },
  flowDemo: { email: 'kabir@example.com', password: 'Candidate@123' },
  practice: { email: 'meera@example.com', password: 'Candidate@123' },
};

let passed = 0;
let failed = 0;
const errors = [];

function ok(name) {
  passed++;
  console.log(`  ✓ ${name}`);
}

function fail(name, detail) {
  failed++;
  const msg = `${name}: ${detail}`;
  errors.push(msg);
  console.log(`  ✗ ${msg}`);
}

async function api(path, init = {}, token) {
  const headers = { 'Content-Type': 'application/json', ...(init.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${API}/v1${path}`, { ...init, headers });
  const text = await res.text();
  let body;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { res, body };
}

async function login(account) {
  const { res, body } = await api('/auth/login', {
    method: 'POST',
    body: JSON.stringify(account),
  });
  if (!res.ok) throw new Error(body?.message || res.statusText);
  return body;
}

async function testApiHealth() {
  const res = await fetch(`${API}/v1/health`);
  const body = await res.json();
  if (res.ok && body.ok) ok('API health');
  else fail('API health', `${res.status} ${JSON.stringify(body)}`);

  const ready = await fetch(`${API}/v1/health/ready`);
  const readyBody = await ready.json();
  if (ready.ok && (readyBody.status === 'ready' || readyBody.ok === true)) ok('API ready (deep health)');
  else fail('API ready', `${ready.status} ${JSON.stringify(readyBody)}`);
}

async function testAuthFlows() {
  for (const [role, creds] of Object.entries(ACCOUNTS)) {
    try {
      const auth = await login(creds);
      if (!auth.accessToken || !auth.user?.role) throw new Error('missing token or user');
      ok(`Login as ${role} (${auth.user.role})`);

      const { res, body } = await api('/auth/me', {}, auth.accessToken);
      if (!res.ok || !body.user?.email) fail(`/auth/me ${role}`, body?.message || res.status);
      else ok(`/auth/me ${role}`);
    } catch (e) {
      fail(`Login ${role}`, e.message);
    }
  }
}

async function findLiveSession(sessions) {
  return sessions.find((s) => s.status === 'LIVE' && s.title?.includes('Live Morning')) || sessions.find((s) => s.status === 'LIVE');
}

async function findPracticeSession(enrollments) {
  const row = enrollments.find((e) => e.session?.title?.includes('Practice') || e.session?.assessment?.title?.includes('Practice'));
  return row?.session?.id;
}

async function testAdminData() {
  const auth = await login(ACCOUNTS.admin);
  const { res: aRes, body: assessments } = await api('/assessments', {}, auth.accessToken);
  if (aRes.ok && Array.isArray(assessments) && assessments.length > 0) ok('Admin assessments list');
  else fail('Admin assessments list', JSON.stringify(assessments));

  const { res: sRes, body: sessions } = await api('/sessions', {}, auth.accessToken);
  if (sRes.ok && Array.isArray(sessions) && sessions.length > 0) ok('Admin sessions list');
  else fail('Admin sessions list', JSON.stringify(sessions));

  const liveId = (await findLiveSession(sessions))?.id;
  if (liveId) {
    const { res: liveRes, body: live } = await api(`/sessions/${liveId}/live`, {}, auth.accessToken);
    if (liveRes.ok && Array.isArray(live.attempts)) ok('Session live monitor data');
    else fail('Session live monitor data', JSON.stringify(live));
  }

  return { auth, sessions };
}

async function testWaitingRoomAndPrecheck(liveSessionId) {
  if (!liveSessionId) return;

  const waitingAuth = await login(ACCOUNTS.waiting);
  const { res: preRes, body: pre } = await api(`/candidate/sessions/${liveSessionId}/precheck`, {}, waitingAuth.accessToken);
  if (preRes.ok && pre.passed) ok('Waiting candidate precheck status');
  else fail('Waiting candidate precheck status', JSON.stringify(pre));

  const { res: joinRes, body: join } = await api(
    `/candidate/sessions/${liveSessionId}/waiting-room/join`,
    { method: 'POST' },
    waitingAuth.accessToken,
  );
  const joined = joinRes.ok && (join.status === 'waiting' || join.status === 'admitted');
  if (joined) ok(`Join waiting room (${join.status})`);
  else fail('Join waiting room', JSON.stringify(join));

  const invAuth = await login(ACCOUNTS.invigilator);
  const { res: listRes, body: list } = await api(`/sessions/${liveSessionId}/waiting-room`, {}, invAuth.accessToken);
  if (listRes.ok && Array.isArray(list)) ok('Invigilator waiting room list');
  else fail('Invigilator waiting room list', JSON.stringify(list));

  const waitingRow = list.find((c) => c.candidate?.email === ACCOUNTS.waiting.email);
  if (waitingRow) {
    const { res: accRes } = await api(
      `/sessions/${liveSessionId}/enrollments/${waitingRow.id}/accommodations`,
      { method: 'PATCH', body: JSON.stringify({ extraTimeMinutes: 10 }) },
      invAuth.accessToken,
    );
    if (accRes.ok) ok('Update accommodations');
    else fail('Update accommodations', accRes.status);
  } else if (join.status === 'admitted') {
    ok('Update accommodations (skip — already admitted)');
  } else {
    fail('Update accommodations', 'candidate not in waiting room');
  }

  if (waitingRow && !waitingRow.admittedAt) {
    const { res: admitRes, body: admit } = await api(
      `/sessions/${liveSessionId}/admit`,
      { method: 'POST', body: JSON.stringify({ candidateIds: [waitingRow.candidateId] }) },
      invAuth.accessToken,
    );
    if (admitRes.ok && admit.admitted >= 1) ok('Admit candidate from waiting room');
    else fail('Admit candidate', JSON.stringify(admit));
  } else if (join.status === 'admitted' || waitingRow?.admittedAt) {
    ok('Admit candidate from waiting room (already admitted)');
  } else {
    fail('Admit candidate', 'no waiting candidate to admit');
  }

  const { res: startRes, body: startBody } = await api(
    `/attempts/sessions/${liveSessionId}/start`,
    { method: 'POST', body: JSON.stringify({}) },
    waitingAuth.accessToken,
  );
  if (startRes.ok && startBody.attemptId) ok('Admitted candidate can start exam');
  else if (startRes.status === 409 || startBody?.message?.includes?.('attempt')) ok('Admitted candidate can start exam (active attempt exists)');
  else fail('Admitted candidate start', JSON.stringify(startBody));
}

async function testPrecheckFlow(liveSessionId) {
  if (!liveSessionId) return;
  const auth = await login(ACCOUNTS.flowDemo);
  const { res: preRes, body: pre } = await api(`/candidate/sessions/${liveSessionId}/precheck`, {}, auth.accessToken);
  if (!preRes.ok) {
    fail('Precheck status (flow demo)', JSON.stringify(pre));
    return;
  }
  ok('Precheck status (flow demo)');

  const { res: subRes, body: sub } = await api(
    `/candidate/sessions/${liveSessionId}/precheck`,
    {
      method: 'POST',
      body: JSON.stringify({
        camera: true,
        microphone: true,
        browser: 'Chrome/smoke',
        fullscreen: true,
        bandwidthMbps: 10,
      }),
    },
    auth.accessToken,
  );
  if (subRes.ok && sub.passed) ok('Submit precheck');
  else fail('Submit precheck', JSON.stringify(sub));

  if (pre.admittedAt) ok('Flow demo already admitted (skip waiting)');
  else {
    const inv = await login(ACCOUNTS.invigilator);
    const { res: listRes, body: list } = await api(`/sessions/${liveSessionId}/waiting-room`, {}, inv.accessToken);
    const kabir = list.find((c) => c.candidate?.email === ACCOUNTS.flowDemo.email);
    if (kabir) {
      const { res: admitRes } = await api(
        `/sessions/${liveSessionId}/admit`,
        { method: 'POST', body: JSON.stringify({ candidateIds: [kabir.candidateId] }) },
        inv.accessToken,
      );
      if (admitRes.ok) ok('Admit flow-demo candidate');
      else fail('Admit flow-demo candidate', admitRes.status);
    }
  }
}

async function testCandidatePracticeFlow(sessions) {
  const practiceSession = sessions.find((s) => s.title?.includes('Practice'));
  const sessionId = practiceSession?.id;
  if (!sessionId) {
    fail('Practice session lookup', 'no practice session in admin list');
    return;
  }
  ok('Practice session lookup');

  let auth = await login(ACCOUNTS.practice);
  let { res: startRes, body: exam } = await api(
    `/attempts/sessions/${sessionId}/start`,
    { method: 'POST', body: JSON.stringify({}) },
    auth.accessToken,
  );

  if (startRes.status === 409 && String(exam?.message || '').includes('Max attempts')) {
    const { res: resRes, body: results } = await api('/candidate/results', {}, auth.accessToken);
    if (resRes.ok && Array.isArray(results)) {
      ok('Start practice exam (max attempts — prior runs)');
      ok('Autosave answers (practice — skipped)');
      ok('Proctoring event (practice — skipped)');
      ok('Submit practice exam (skipped)');
      return;
    }
  }

  if (!startRes.ok || !exam.attemptId) {
    fail('Start practice exam', JSON.stringify(exam));
    return;
  }
  ok('Start practice exam');

  const qId = exam.questions?.[0]?.id;
  const { res: saveRes, body: saveBody } = await api(
    `/attempts/${exam.attemptId}/answers`,
    { method: 'PATCH', body: JSON.stringify({ answers: qId ? { [qId]: 0 } : {} }) },
    auth.accessToken,
  );
  if (saveRes.ok && saveBody.ok) ok('Autosave answers (practice)');
  else fail('Autosave answers (practice)', JSON.stringify(saveBody));

  const { res: evtRes } = await api(
    '/proctoring/events',
    { method: 'POST', body: JSON.stringify({ attemptId: exam.attemptId, type: 'tab_switch', detail: 'smoke test' }) },
    auth.accessToken,
  );
  if (evtRes.ok) ok('Proctoring event (practice)');
  else fail('Proctoring event (practice)', evtRes.status);

  const { res: subRes, body: subBody } = await api(`/attempts/${exam.attemptId}/submit`, { method: 'POST' }, auth.accessToken);
  if (subRes.ok && subBody.submitted) ok('Submit practice exam');
  else fail('Submit practice exam', JSON.stringify(subBody));
}

async function testCandidateResumeFlow() {
  const auth = await login(ACCOUNTS.candidate);
  const { res, body } = await api('/candidate/sessions', {}, auth.accessToken);
  if (!res.ok) return fail('Candidate enrollments (resume)', JSON.stringify(body));
  ok('Candidate enrollments (resume)');

  const live = body.find((e) => e.attempt?.status === 'IN_PROGRESS');
  if (!live) return ok('Skip resume (no in-progress attempt)');

  const { res: startRes, body: exam } = await api(
    `/attempts/sessions/${live.session.id}/start`,
    { method: 'POST', body: JSON.stringify({}) },
    auth.accessToken,
  );
  if (startRes.ok && exam.attemptId === live.attempt.id) ok('Resume in-progress exam');
  else fail('Resume in-progress exam', JSON.stringify(exam));
}

async function testInvigilatorAnalytics(sessions) {
  const auth = await login(ACCOUNTS.invigilator);
  const sessionId = (await findLiveSession(sessions))?.id;
  if (!sessionId) return;

  const { res, body } = await api(`/analytics/session/${sessionId}`, {}, auth.accessToken);
  if (res.ok && typeof body.total === 'number') ok('Session analytics');
  else fail('Session analytics', JSON.stringify(body));

  const { res: evRes, body: events } = await api(`/proctoring/sessions/${sessionId}/events`, {}, auth.accessToken);
  if (evRes.ok && Array.isArray(events)) ok('Proctoring session events');
  else fail('Proctoring session events', evRes.status);

  if (events?.[0]?.id) {
    const { res: detRes, body: det } = await api(`/proctoring/events/${events[0].id}`, {}, auth.accessToken);
    if (detRes.ok && det.id) ok('Proctor event detail (snapshot)');
    else fail('Proctor event detail', JSON.stringify(det));
  }

  const attemptId = events?.[0]?.attemptId;
  if (attemptId) {
    const { res: intRes } = await api(
      `/proctoring/attempts/${attemptId}/intervene`,
      { method: 'POST', body: JSON.stringify({ action: 'warn' }) },
      auth.accessToken,
    );
    if (intRes.ok) ok('Invigilator intervene');
    else fail('Invigilator intervene', intRes.status);
  }
}

async function testPhase4() {
  const auth = await login(ACCOUNTS.admin);

  const { res: bRes, body: batches } = await api('/batches', {}, auth.accessToken);
  if (bRes.ok && Array.isArray(batches)) ok('Batches list');
  else fail('Batches list', JSON.stringify(batches));

  const { res: bcRes, body: newBatch } = await api(
    '/batches',
    { method: 'POST', body: JSON.stringify({ name: 'Smoke Batch', code: `SMK${Date.now() % 1000}` }) },
    auth.accessToken,
  );
  if (bcRes.ok && newBatch?.id) ok('Create batch');
  else fail('Create batch', JSON.stringify(newBatch));

  const assessments = await api('/assessments', {}, auth.accessToken);
  const assessmentId = assessments.body?.[0]?.id;
  if (assessmentId) {
    const { res: pRes, body: pool } = await api(
      `/assessments/${assessmentId}/pools`,
      { method: 'POST', body: JSON.stringify({ name: 'Smoke pool', pickCount: 1 }) },
      auth.accessToken,
    );
    if (pRes.ok && pool?.id) ok('Create question pool');
    else fail('Create question pool', JSON.stringify(pool));
  }

  const { res: gRes, body: google } = await api(
    '/auth/google',
    { method: 'POST', body: JSON.stringify({ email: 'admin@invigil.dev', name: 'Admin', googleId: 'smoke-google' }) },
  );
  if (gRes.ok && google?.accessToken) ok('Google OAuth demo');
  else fail('Google OAuth demo', JSON.stringify(google));

  const { res: dRes, body: deliveries } = await api('/settings/webhooks/deliveries', {}, auth.accessToken);
  if (dRes.ok && Array.isArray(deliveries)) ok('Webhook deliveries');
  else fail('Webhook deliveries', JSON.stringify(deliveries));
}

async function testPhase3Admin() {
  const auth = await login(ACCOUNTS.admin);

  const { res: nRes, body: notifications } = await api('/notifications', {}, auth.accessToken);
  if (nRes.ok && Array.isArray(notifications)) ok('Admin notifications list');
  else fail('Admin notifications list', JSON.stringify(notifications));

  const { res: uRes, body: unread } = await api('/notifications/unread-count', {}, auth.accessToken);
  if (uRes.ok && typeof unread.count === 'number') ok('Admin unread notifications');
  else fail('Admin unread notifications', JSON.stringify(unread));

  const { res: cRes, body: certs } = await api('/certificates', {}, auth.accessToken);
  if (cRes.ok && Array.isArray(certs)) ok('Admin certificates list');
  else fail('Admin certificates list', JSON.stringify(certs));

  const { res: oRes, body: org } = await api('/organizations/current', {}, auth.accessToken);
  if (oRes.ok && org?.name) ok('Organization current');
  else fail('Organization current', JSON.stringify(org));

  const { res: olRes, body: orgs } = await api('/organizations', {}, auth.accessToken);
  if (olRes.ok && Array.isArray(orgs) && orgs.length > 0) ok('Organizations list');
  else fail('Organizations list', JSON.stringify(orgs));

  const { res: pRes, body: policies } = await api('/settings/policies', {}, auth.accessToken);
  if (pRes.ok && policies) ok('Settings policies');
  else fail('Settings policies', JSON.stringify(policies));

  const { res: dRes, body: depts } = await api('/settings/departments', {}, auth.accessToken);
  if (dRes.ok && Array.isArray(depts)) ok('Settings departments');
  else fail('Settings departments', JSON.stringify(depts));

  const { res: wRes, body: webhook } = await api(
    '/settings/webhooks',
    { method: 'POST', body: JSON.stringify({ url: 'https://example.com/hook', events: ['result.published'] }) },
    auth.accessToken,
  );
  if (wRes.ok && webhook?.id) ok('Create webhook');
  else fail('Create webhook', JSON.stringify(webhook));

  const { res: whRes, body: webhooks } = await api('/settings/webhooks', {}, auth.accessToken);
  if (whRes.ok && Array.isArray(webhooks) && webhooks.length > 0) ok('List webhooks');
  else fail('List webhooks', JSON.stringify(webhooks));

  const { res: aRes, body: audit } = await api('/settings/audit-logs', {}, auth.accessToken);
  if (aRes.ok && Array.isArray(audit)) ok('Audit logs');
  else fail('Audit logs', JSON.stringify(audit));

  const { res: aoRes, body: overview } = await api('/analytics/overview', {}, auth.accessToken);
  if (aoRes.ok && overview) ok('Analytics overview');
  else fail('Analytics overview', JSON.stringify(overview));
}

async function testEvaluatorGrading() {
  const auth = await login(ACCOUNTS.evaluator);
  const { res, body } = await api('/grading/queue', {}, auth.accessToken);
  if (res.ok && Array.isArray(body)) ok('Evaluator grading queue');
  else fail('Evaluator grading queue', JSON.stringify(body));

  if (body?.[0]?.id) {
    const { res: detRes } = await api(`/grading/tasks/${body[0].id}`, {}, auth.accessToken);
    if (detRes.ok) ok('Grading task detail');
    else fail('Grading task detail', detRes.status);
  }
}

async function testIdentityQueue() {
  const auth = await login(ACCOUNTS.invigilator);
  const { res, body } = await api('/identity/verifications?status=PENDING', {}, auth.accessToken);
  if (res.ok && Array.isArray(body)) ok('Identity verification queue');
  else fail('Identity verification queue', JSON.stringify(body));
}

async function testCandidateCertificates() {
  const auth = await login(ACCOUNTS.candidate);
  const { res, body } = await api('/certificates/mine', {}, auth.accessToken);
  if (res.ok && Array.isArray(body)) ok('Candidate my certificates');
  else fail('Candidate my certificates', JSON.stringify(body));

  const { res: resRes, body: results } = await api('/candidate/results', {}, auth.accessToken);
  if (resRes.ok && Array.isArray(results)) ok('Candidate results');
  else fail('Candidate results', JSON.stringify(results));
}

async function testOtpFlow() {
  const email = `smoke-${Date.now()}@test.dev`;
  const { res: reqRes } = await api('/auth/otp/request', { method: 'POST', body: JSON.stringify({ email }) });
  if (!reqRes.ok) {
    fail('OTP request', reqRes.status);
    return;
  }
  ok('OTP request');

  const { res: badRes } = await api('/auth/otp/verify', {
    method: 'POST',
    body: JSON.stringify({ email, code: '000000' }),
  });
  if (badRes.status === 400) ok('OTP rejects invalid code');
  else fail('OTP rejects invalid code', badRes.status);
}

const WEB_ROUTES = [
  '/',
  '/login',
  '/dashboard',
  '/dashboard/admin',
  '/dashboard/trainer',
  '/dashboard/assessments',
  '/dashboard/invigilator',
  '/dashboard/candidate',
  '/dashboard/candidate/results',
  '/dashboard/evaluator',
  '/dashboard/identity',
  '/dashboard/question-bank',
  '/dashboard/candidates',
  '/dashboard/coding',
  '/dashboard/sql',
  '/dashboard/reports',
  '/dashboard/analytics',
  '/dashboard/certificates',
  '/dashboard/notifications',
  '/dashboard/organizations',
  '/dashboard/settings',
  '/certificates/verify/CERT-PRIYA-2026',
];

async function testWebRoutes(sessions) {
  for (const route of WEB_ROUTES) {
    try {
      const res = await fetch(`${WEB}${route}`, { redirect: 'manual' });
      if (res.status === 200 || res.status === 307 || res.status === 308) ok(`Web ${route} (${res.status})`);
      else fail(`Web ${route}`, `status ${res.status}`);
    } catch (e) {
      fail(`Web ${route}`, e.message);
    }
  }

  const liveId = (await findLiveSession(sessions || []))?.id;
  if (liveId) {
    for (const route of [`/exam/${liveId}/precheck`, `/exam/${liveId}/waiting`]) {
      try {
        const res = await fetch(`${WEB}${route}`, { redirect: 'manual' });
        if (res.status === 200 || res.status === 307 || res.status === 308) ok(`Web ${route} (${res.status})`);
        else fail(`Web ${route}`, `status ${res.status}`);
      } catch (e) {
        fail(`Web ${route}`, e.message);
      }
    }
  }
}

async function runPass(passNum) {
  console.log(`\n═══ Smoke test pass ${passNum} ═══`);
  await testApiHealth();
  await testAuthFlows();
  const { sessions } = await testAdminData();
  const liveSessionId = (await findLiveSession(sessions))?.id;

  if (passNum === 1) {
    await testWaitingRoomAndPrecheck(liveSessionId);
    await testPrecheckFlow(liveSessionId);
  }
  await testCandidateResumeFlow();
  if (passNum === 1) await testCandidatePracticeFlow(sessions);
  await testInvigilatorAnalytics(sessions);
  await testIdentityQueue();
  await testPhase3Admin();
  await testPhase4();
  await testEvaluatorGrading();
  await testCandidateCertificates();
  await testOtpFlow();
  if (!process.argv.includes('--api-only')) await testWebRoutes(sessions);
}

async function main() {
  console.log(`API: ${API}`);
  console.log(`WEB: ${WEB}`);
  const passes = Number(process.env.SMOKE_PASSES || 2);
  for (let i = 1; i <= passes; i++) {
    await runPass(i);
  }
  console.log(`\n═══ Summary ═══`);
  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);
  if (errors.length) {
    console.log('\nFailures:');
    errors.forEach((e) => console.log(`  - ${e}`));
    process.exit(1);
  }
  console.log('\nAll smoke tests passed.');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
