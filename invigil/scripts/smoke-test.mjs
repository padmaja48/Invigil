#!/usr/bin/env node
/**
 * End-to-end smoke tests for Invigil enterprise API + web routes.
 * Usage: node scripts/smoke-test.mjs [--web-only]
 */
const API = process.env.API_URL || 'http://localhost:4000';
const WEB = process.env.WEB_URL || 'http://localhost:3000';

const ACCOUNTS = {
  admin: { email: 'admin@invigil.dev', password: 'admin1234' },
  candidate: { email: 'priya@example.com', password: 'Candidate@123' },
  candidate2: { email: 'arjun@example.com', password: 'Candidate@123' },
  invigilator: { email: 'invigilator@invigil.dev', password: 'admin1234' },
  evaluator: { email: 'evaluator@invigil.dev', password: 'admin1234' },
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

async function testAdminData() {
  const auth = await login(ACCOUNTS.admin);
  const { res: aRes, body: assessments } = await api('/assessments', {}, auth.accessToken);
  if (aRes.ok && Array.isArray(assessments) && assessments.length > 0) ok('Admin assessments list');
  else fail('Admin assessments list', JSON.stringify(assessments));

  const { res: sRes, body: sessions } = await api('/sessions', {}, auth.accessToken);
  if (sRes.ok && Array.isArray(sessions) && sessions.length > 0) ok('Admin sessions list');
  else fail('Admin sessions list', JSON.stringify(sessions));

  return { auth, sessions };
}

async function testCandidateExamFlow(sessions, candidateKey = 'candidate') {
  const auth = await login(ACCOUNTS[candidateKey]);
  const { res, body } = await api('/candidate/sessions', {}, auth.accessToken);
  if (!res.ok || !Array.isArray(body) || body.length === 0) {
    fail(`Candidate enrollments (${candidateKey})`, JSON.stringify(body));
    return;
  }
  ok(`Candidate enrollments (${candidateKey})`);

  const sessionId = body[0].session?.id || sessions?.[0]?.id;
  if (!sessionId) {
    fail('Candidate exam start', 'no session id');
    return;
  }

  const existing = body[0].attempt;
  if (existing?.status === 'SUBMITTED') {
    const { res: resRes, body: results } = await api('/candidate/results', {}, auth.accessToken);
    if (resRes.ok && Array.isArray(results) && results.length > 0) ok(`Candidate results (${candidateKey})`);
    else fail(`Candidate results (${candidateKey})`, JSON.stringify(results));
    return;
  }

  const { res: startRes, body: exam } = await api(
    `/attempts/sessions/${sessionId}/start`,
    { method: 'POST', body: JSON.stringify({ precheck: { identityVerified: true, environmentScanned: true } }) },
    auth.accessToken,
  );
  if (!startRes.ok || !exam.attemptId) {
    fail(`Start exam attempt (${candidateKey})`, JSON.stringify(exam));
    return;
  }
  ok(`Start exam attempt (${candidateKey})`);

  const qId = exam.questions?.[0]?.id;
  const { res: saveRes, body: saveBody } = await api(
    `/attempts/${exam.attemptId}/answers`,
    { method: 'PATCH', body: JSON.stringify({ answers: qId ? { [qId]: 0 } : {} }) },
    auth.accessToken,
  );
  if (saveRes.ok && saveBody.ok) ok('Autosave answers');
  else fail('Autosave answers', JSON.stringify(saveBody));

  const { res: evtRes } = await api(
    '/proctoring/events',
    { method: 'POST', body: JSON.stringify({ attemptId: exam.attemptId, type: 'TAB_SWITCH', detail: 'smoke test' }) },
    auth.accessToken,
  );
  if (evtRes.ok) ok('Proctoring event');
  else fail('Proctoring event', evtRes.status);

  const { res: subRes, body: subBody } = await api(
    `/attempts/${exam.attemptId}/submit`,
    { method: 'POST' },
    auth.accessToken,
  );
  if (subRes.ok && subBody.submitted) ok('Submit exam');
  else fail('Submit exam', JSON.stringify(subBody));

  // Second submit should fail
  const { res: dupRes } = await api(`/attempts/${exam.attemptId}/submit`, { method: 'POST' }, auth.accessToken);
  if (dupRes.status === 409) ok('Reject duplicate submit');
  else fail('Reject duplicate submit', `expected 409 got ${dupRes.status}`);
}

async function testInvigilatorAnalytics(sessions) {
  const auth = await login(ACCOUNTS.invigilator);
  const sessionId = sessions?.[0]?.id;
  if (!sessionId) return;

  const { res, body } = await api(`/analytics/session/${sessionId}`, {}, auth.accessToken);
  if (res.ok && typeof body.total === 'number') ok('Session analytics');
  else fail('Session analytics', JSON.stringify(body));

  const { res: evRes } = await api(`/proctoring/sessions/${sessionId}/events`, {}, auth.accessToken);
  if (evRes.ok) ok('Proctoring session events');
  else fail('Proctoring session events', evRes.status);
}

async function testPhase4() {
  const auth = await login(ACCOUNTS.admin);

  const { res: bRes, body: batches } = await api('/batches', {}, auth.accessToken);
  if (bRes.ok && Array.isArray(batches)) ok('Batches list');
  else fail('Batches list', JSON.stringify(batches));

  const { res: bcRes, body: newBatch } = await api(
    '/batches',
    { method: 'POST', body: JSON.stringify({ name: 'Smoke Batch', code: 'SMK' }) },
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
}

async function testEvaluatorGrading() {
  const auth = await login(ACCOUNTS.evaluator);
  const { res, body } = await api('/grading/queue', {}, auth.accessToken);
  if (res.ok && Array.isArray(body)) ok('Evaluator grading queue');
  else fail('Evaluator grading queue', JSON.stringify(body));
}

async function testCandidateCertificates() {
  const auth = await login(ACCOUNTS.candidate);
  const { res, body } = await api('/certificates/mine', {}, auth.accessToken);
  if (res.ok && Array.isArray(body)) ok('Candidate my certificates');
  else fail('Candidate my certificates', JSON.stringify(body));
}

async function testOtpFlow() {
  const email = `smoke-${Date.now()}@test.dev`;
  const { res: reqRes } = await api('/auth/otp/request', { method: 'POST', body: JSON.stringify({ email }) });
  if (!reqRes.ok) {
    fail('OTP request', reqRes.status);
    return;
  }
  ok('OTP request');

  // Invalid code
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
  '/dashboard/assessments',
  '/dashboard/invigilator',
  '/dashboard/candidate',
  '/dashboard/candidate/results',
  '/dashboard/evaluator',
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
];

async function testWebRoutes() {
  for (const route of WEB_ROUTES) {
    try {
      const res = await fetch(`${WEB}${route}`, { redirect: 'manual' });
      if (res.status === 200 || res.status === 307 || res.status === 308) ok(`Web ${route} (${res.status})`);
      else fail(`Web ${route}`, `status ${res.status}`);
    } catch (e) {
      fail(`Web ${route}`, e.message);
    }
  }
}

async function runPass(passNum) {
  console.log(`\n═══ Smoke test pass ${passNum} ═══`);
  await testApiHealth();
  await testAuthFlows();
  const { sessions } = await testAdminData();
  const candidateKey = passNum === 1 ? 'candidate' : 'candidate2';
  await testCandidateExamFlow(sessions, candidateKey);
  await testInvigilatorAnalytics(sessions);
  await testPhase3Admin();
  await testPhase4();
  await testEvaluatorGrading();
  await testCandidateCertificates();
  await testOtpFlow();
  if (!process.argv.includes('--api-only')) await testWebRoutes();
}

async function main() {
  console.log(`API: ${API}`);
  console.log(`WEB: ${WEB}`);
  const passes = Number(process.env.SMOKE_PASSES || 3);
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
