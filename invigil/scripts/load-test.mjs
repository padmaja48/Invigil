#!/usr/bin/env node
/**
 * Load test for Invigil API — simulates concurrent exam traffic.
 * Usage: node scripts/load-test.mjs [--users=50] [--duration=60]
 *
 * Requires API + Redis + Postgres running with seeded data.
 */
const API = process.env.API_URL || 'http://localhost:4000';
const USERS = Number(process.argv.find((a) => a.startsWith('--users='))?.split('=')[1] || 50);
const DURATION_SEC = Number(process.argv.find((a) => a.startsWith('--duration='))?.split('=')[1] || 60);

const BASE_EMAIL = 'loadtest';
const PASSWORD = 'Candidate@123';

const stats = { login: 0, start: 0, save: 0, proctor: 0, errors: 0 };

async function api(path, init = {}, token) {
  const headers = { 'Content-Type': 'application/json', ...(init.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${API}/v1${path}`, { ...init, headers });
  const body = await res.json().catch(() => ({}));
  return { res, body };
}

async function ensureCandidate(i) {
  const email = `${BASE_EMAIL}${i}@test.dev`;
  await api('/auth/otp/request', { method: 'POST', body: JSON.stringify({ email }) });
  const { res, body } = await api('/auth/otp/verify', { method: 'POST', body: JSON.stringify({ email, code: '000000' }) });
  if (res.ok) return body;
  const login = await api('/auth/login', { method: 'POST', body: JSON.stringify({ email, password: PASSWORD }) });
  return login.body;
}

async function worker(i) {
  try {
    let auth = await ensureCandidate(i);
    if (!auth.accessToken) {
      const admin = await api('/auth/login', { method: 'POST', body: JSON.stringify({ email: 'admin@invigil.dev', password: 'admin1234' }) });
      const sessions = await api('/sessions', {}, admin.body.accessToken);
      const sessionId = sessions.body?.[0]?.id;
      if (!sessionId) throw new Error('No session');
      await api(`/sessions/${sessionId}/enroll`, {
        method: 'POST',
        body: JSON.stringify({ candidates: [{ name: `Load ${i}`, email: `${BASE_EMAIL}${i}@test.dev` }] }),
      }, admin.body.accessToken);
      auth = await api('/auth/login', { method: 'POST', body: JSON.stringify({ email: `${BASE_EMAIL}${i}@test.dev`, password: PASSWORD }) }).then((r) => r.body);
    }
    if (!auth.accessToken) throw new Error('Auth failed');
    stats.login++;

    const enrollments = await api('/candidate/sessions', {}, auth.accessToken);
    const sessionId = enrollments.body?.[0]?.session?.id;
    if (!sessionId) throw new Error('No enrollment');

    let attemptId = enrollments.body?.[0]?.attempt?.id;
    if (!attemptId || enrollments.body[0].attempt?.status === 'SUBMITTED') {
      const start = await api(`/attempts/sessions/${sessionId}/start`, {
        method: 'POST',
        body: JSON.stringify({ precheck: { identityVerified: true, environmentScanned: true } }),
      }, auth.accessToken);
      if (!start.res.ok) throw new Error(JSON.stringify(start.body));
      attemptId = start.body.attemptId;
      stats.start++;
    }

    const end = Date.now() + DURATION_SEC * 1000;
    while (Date.now() < end) {
      const qId = 'dummy';
      const save = await api(`/attempts/${attemptId}/answers`, {
        method: 'PATCH',
        body: JSON.stringify({ answers: { [qId]: Math.random() } }),
      }, auth.accessToken);
      if (save.res.ok) stats.save++;
      await api('/proctoring/events', {
        method: 'POST',
        body: JSON.stringify({ attemptId, type: 'tab_switch', detail: 'load test' }),
      }, auth.accessToken).then((r) => { if (r.res.ok) stats.proctor++; });
      await new Promise((r) => setTimeout(r, 3000));
    }
  } catch {
    stats.errors++;
  }
}

async function main() {
  console.log(`Load test: ${USERS} users for ${DURATION_SEC}s against ${API}`);
  const ready = await fetch(`${API}/v1/health/ready`).then((r) => r.json()).catch(() => ({ ok: false }));
  if (!ready.ok) {
    console.error('API not ready:', ready);
    process.exit(1);
  }
  const started = Date.now();
  await Promise.all(Array.from({ length: USERS }, (_, i) => worker(i + 1)));
  const elapsed = ((Date.now() - started) / 1000).toFixed(1);
  console.log('\nResults:');
  console.log(`  elapsed: ${elapsed}s`);
  console.log(`  logins:  ${stats.login}`);
  console.log(`  starts:  ${stats.start}`);
  console.log(`  saves:   ${stats.save}`);
  console.log(`  proctor: ${stats.proctor}`);
  console.log(`  errors:  ${stats.errors}`);
  process.exit(stats.errors > USERS * 0.2 ? 1 : 0);
}

main();
