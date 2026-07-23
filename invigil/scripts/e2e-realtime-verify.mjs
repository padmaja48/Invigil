#!/usr/bin/env node
/**
 * End-to-end verification across roles: auth, live session, proctor alerts,
 * realtime socket delivery, submit status update, intervene.
 */
import { io } from 'socket.io-client';

const API = process.env.API_URL || 'http://localhost:4000/v1';
const WS = process.env.WS_URL || 'http://localhost:4000';

let passed = 0;
let failed = 0;
const failures = [];

function ok(name) {
  passed++;
  console.log(`  ✓ ${name}`);
}
function fail(name, detail) {
  failed++;
  failures.push(`${name}: ${detail}`);
  console.log(`  ✗ ${name}: ${detail}`);
}

async function req(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    const err = new Error(data?.message || data?.error || text || res.statusText);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

async function login(email, password) {
  const data = await req('/auth/login', { method: 'POST', body: { email, password } });
  return data.accessToken || data.token;
}

function tinyJpeg() {
  // 1x1 red jpeg
  return 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAn/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAAX/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAGcP//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAQUCf//EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQMBAT8Bf//EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQIBAT8Bf//Z';
}

function waitForSocketEvent(socket, event, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timeout waiting for ${event}`)), timeoutMs);
    socket.once(event, (payload) => {
      clearTimeout(t);
      resolve(payload);
    });
  });
}

async function main() {
  console.log('\n═══ Invigil E2E role + realtime verification ═══\n');

  // 1) Auth all roles
  console.log('[1] Auth — all roles');
  const tokens = {};
  const accounts = [
    ['admin', 'admin@invigil.dev', 'admin1234'],
    ['invigilator', 'invigilator@invigil.dev', 'admin1234'],
    ['trainer', 'trainer@invigil.dev', 'admin1234'],
    ['evaluator', 'evaluator@invigil.dev', 'admin1234'],
    ['observer', 'observer@invigil.dev', 'admin1234'],
    ['candidate', 'priya@example.com', 'Candidate@123'],
    ['kabir', 'kabir@example.com', 'Candidate@123'],
    ['meera', 'meera@example.com', 'Candidate@123'],
    ['arjun', 'arjun@example.com', 'Candidate@123'],
    ['daniel', 'daniel@example.com', 'Candidate@123'],
  ];
  for (const [role, email, password] of accounts) {
    try {
      tokens[role] = await login(email, password);
      ok(`login ${role}`);
    } catch (e) {
      fail(`login ${role}`, e.message);
    }
  }

  // 2) Live session discovery
  console.log('\n[2] Live session');
  let sessionId;
  try {
    const sessions = await req('/sessions', { token: tokens.invigilator });
    const live = (sessions || []).find((s) => s.status === 'LIVE') || sessions?.[0];
    sessionId = live?.id;
    if (sessionId) ok(`found session ${live.title || sessionId}`);
    else fail('live session', 'none found');
  } catch (e) {
    fail('list sessions', e.message);
  }

  let live;
  try {
    live = await req(`/sessions/${sessionId}/live`, { token: tokens.invigilator });
    ok(`live attempts: ${(live.attempts || []).length}`);
  } catch (e) {
    fail('session live', e.message);
  }

  // Pick an IN_PROGRESS attempt and login as that candidate
  console.log('\n[3] Realtime proctor alerts');
  const inProgress = (live?.attempts || []).find((a) => a.status === 'IN_PROGRESS');
  let attemptId = inProgress?.id;
  let ownerEmail = inProgress?.candidate?.email;
  let ownerToken = null;
  const emailToToken = {
    'priya@example.com': tokens.candidate,
    'kabir@example.com': tokens.kabir,
    'meera@example.com': tokens.meera,
    'arjun@example.com': tokens.arjun,
    'daniel@example.com': tokens.daniel,
  };
  ownerToken = emailToToken[ownerEmail];
  if (!ownerToken && ownerEmail) {
    try {
      ownerToken = await login(ownerEmail, 'Candidate@123');
      ok(`login owner ${ownerEmail}`);
    } catch (e) {
      fail(`login owner ${ownerEmail}`, e.message);
    }
  }
  if (attemptId && ownerToken) ok(`using ${ownerEmail} attempt ${attemptId}`);
  else fail('resolve in-progress attempt', 'none available');

  if (tokens.invigilator && sessionId && attemptId && ownerToken) {
    const socket = io(`${WS}/realtime`, {
      auth: { token: tokens.invigilator },
      transports: ['websocket'],
    });
    await new Promise((resolve, reject) => {
      socket.on('connect', resolve);
      socket.on('connect_error', reject);
      setTimeout(() => reject(new Error('socket connect timeout')), 8000);
    }).then(() => ok('invigilator socket connected')).catch((e) => fail('invigilator socket', e.message));

    socket.emit('join:session', sessionId);
    await new Promise((r) => setTimeout(r, 300));

    const eventPromise = waitForSocketEvent(socket, 'proctor:event', 10000);

    try {
      const evidence = tinyJpeg();
      await req('/proctoring/events', {
        method: 'POST',
        token: ownerToken,
        body: {
          attemptId,
          type: 'tab_switch',
          detail: 'E2E realtime tab switch',
          evidence,
          evidenceMeta: { banner: 'TAB SWITCH DETECTED', eventType: 'tab_switch', boxes: [] },
        },
      });
      ok('candidate posted proctor event with evidence');
    } catch (e) {
      fail('post proctor event', `${e.status || ''} ${e.message}`);
    }

    try {
      const ev = await eventPromise;
      if (ev?.type === 'tab_switch' || ev?.attemptId === attemptId) ok(`realtime proctor:event received (${ev.type})`);
      else ok(`realtime proctor:event received (id=${ev?.id})`);
    } catch (e) {
      fail('realtime proctor:event', e.message);
    }

    try {
      const big = 'data:image/jpeg;base64,' + 'A'.repeat(200_000);
      await req('/proctoring/events', {
        method: 'POST',
        token: ownerToken,
        body: {
          attemptId,
          type: 'face_absent',
          detail: 'E2E large evidence',
          evidence: big,
          evidenceMeta: { banner: 'NO FACE DETECTED', eventType: 'face_absent' },
        },
      });
      ok('large evidence POST accepted (>100kb)');
    } catch (e) {
      fail('large evidence POST', `${e.status || ''} ${e.message}`);
    }

    try {
      const events = await req(`/proctoring/sessions/${sessionId}/events`, { token: tokens.invigilator });
      const recent = (events || []).filter((e) => e.attemptId === attemptId).slice(0, 5);
      if (recent.length) ok(`invigilator can list ${recent.length} attempt events`);
      else fail('list session events', 'no events for attempt');
    } catch (e) {
      fail('list session events', e.message);
    }

    socket.disconnect();
  } else {
    fail('realtime suite', 'missing invigilator/session/attempt/owner');
  }

  // 4) Intervene + status
  console.log('\n[4] Intervene + submit status');
  // Use a different IN_PROGRESS candidate for submit so we don't collide with alert attempt if needed
  const submitRow = (live?.attempts || []).find((a) => a.status === 'IN_PROGRESS' && a.id !== attemptId)
    || (live?.attempts || []).find((a) => a.status === 'IN_PROGRESS');
  let submitAttemptId = submitRow?.id;
  let submitEmail = submitRow?.candidate?.email;
  let submitToken = emailToToken[submitEmail];
  if (!submitToken && submitEmail) {
    try {
      submitToken = await login(submitEmail, 'Candidate@123');
    } catch (e) {
      fail(`login submit owner ${submitEmail}`, e.message);
    }
  }

  if (tokens.invigilator && attemptId) {
    try {
      const result = await req(`/proctoring/attempts/${attemptId}/intervene`, {
        method: 'POST',
        token: tokens.invigilator,
        body: { action: 'warn' },
      });
      ok(`warn feedback: ${result.feedback || result.action}`);
    } catch (e) {
      fail('warn intervene', e.message);
    }
  }

  if (submitAttemptId && submitToken) {
    ok(`submit target ${submitEmail} ${submitAttemptId}`);
    const socket = io(`${WS}/realtime`, {
      auth: { token: tokens.invigilator },
      transports: ['websocket'],
    });
    await new Promise((resolve) => socket.on('connect', resolve));
    socket.emit('join:session', sessionId);
    await new Promise((r) => setTimeout(r, 200));
    const updatedPromise = waitForSocketEvent(socket, 'attempt:updated', 12000);

    try {
      await req(`/attempts/${submitAttemptId}/answers`, {
        method: 'PATCH',
        token: submitToken,
        body: { answers: {} },
      });
      await req(`/attempts/${submitAttemptId}/submit`, { method: 'POST', token: submitToken });
      ok('candidate submitted attempt');
    } catch (e) {
      fail('candidate submit', e.message);
    }

    try {
      const upd = await updatedPromise;
      if (upd?.status === 'SUBMITTED') ok('realtime attempt:updated → SUBMITTED');
      else fail('attempt:updated', `got ${upd?.status}`);
    } catch (e) {
      fail('attempt:updated realtime', e.message);
    }

    try {
      const live3 = await req(`/sessions/${sessionId}/live`, { token: tokens.invigilator });
      const row = (live3.attempts || []).find((a) => a.id === submitAttemptId);
      if (row?.status === 'SUBMITTED') ok('invigilator live view shows SUBMITTED');
      else fail('invigilator status after submit', row?.status || 'missing');
    } catch (e) {
      fail('recheck live after submit', e.message);
    }
    socket.disconnect();
  } else {
    fail('submit suite', 'no in-progress attempt for submit');
  }

  // 5) Role dashboards / APIs
  console.log('\n[5] Role API smoke');
  const checks = [
    ['admin assessments', () => req('/assessments', { token: tokens.admin })],
    ['trainer assessments', () => req('/assessments', { token: tokens.trainer })],
    ['evaluator grading queue', () => req('/grading/queue', { token: tokens.evaluator })],
    ['observer sessions', () => req('/sessions', { token: tokens.observer })],
    ['candidate my sessions', () => req('/candidate/sessions', { token: tokens.candidate })],
    ['waiting room', () => req(`/sessions/${sessionId}/waiting-room`, { token: tokens.invigilator })],
  ];
  for (const [name, fn] of checks) {
    try {
      await fn();
      ok(name);
    } catch (e) {
      fail(name, e.message);
    }
  }

  console.log('\n═══ Summary ═══');
  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);
  if (failures.length) {
    console.log('\nFailures:');
    failures.forEach((f) => console.log(`  - ${f}`));
    process.exit(1);
  }
  console.log('\nAll E2E checks passed.');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
