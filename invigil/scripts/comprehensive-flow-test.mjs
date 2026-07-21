#!/usr/bin/env node
/**
 * Exercises every API flow used by dashboard buttons and CRUD operations.
 * Complements smoke-test.mjs with the ~60 endpoints not covered there.
 */
const API = process.env.API_URL || 'http://localhost:4000';

const ADMIN = { email: 'admin@invigil.dev', password: 'admin1234' };
const TRAINER = { email: 'trainer@invigil.dev', password: 'admin1234' };
const INVIGILATOR = { email: 'invigilator@invigil.dev', password: 'admin1234' };
const EVALUATOR = { email: 'evaluator@invigil.dev', password: 'admin1234' };
const CANDIDATE = { email: 'priya@example.com', password: 'Candidate@123' };
const FLOW = { email: 'kabir@example.com', password: 'Candidate@123' };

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

async function login(creds) {
  const { res, body } = await api('/auth/login', { method: 'POST', body: JSON.stringify(creds) });
  if (!res.ok) throw new Error(body?.message || res.statusText);
  return body;
}

const TINY_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

async function main() {
  console.log(`Comprehensive flow test — API: ${API}\n`);

  // Health extras
  {
    const { res, body } = await api('/health/live');
    if (res.ok && body.ok !== false) ok('GET /health/live');
    else fail('GET /health/live', JSON.stringify(body));

    const metrics = await fetch(`${API}/v1/metrics`);
    if (metrics.ok) ok('GET /metrics');
    else fail('GET /metrics', metrics.status);
  }

  // Auth extras
  {
    const auth = await login(ADMIN);
    const { res: refRes, body: refBody } = await api('/auth/refresh', {
      method: 'POST',
      body: JSON.stringify({ refreshToken: auth.refreshToken }),
    });
    if (refRes.ok && refBody.accessToken) ok('POST /auth/refresh');
    else fail('POST /auth/refresh', JSON.stringify(refBody));

    const slug = `smoke-org-${Date.now()}`;
    const { res: regRes, body: regBody } = await api('/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        orgName: 'Smoke Test Org',
        adminEmail: `admin-${Date.now()}@smoke.dev`,
        adminPassword: 'SmokePass123!',
        orgSlug: slug,
      }),
    });
    if (regRes.ok && regBody.organization?.id) ok('POST /auth/register');
    else fail('POST /auth/register', JSON.stringify(regBody));

    const { res: fpRes, body: fpBody } = await api('/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email: ADMIN.email }),
    });
    if (fpRes.ok && fpBody.sent !== undefined) ok('POST /auth/forgot-password');
    else fail('POST /auth/forgot-password', JSON.stringify(fpBody));

    const { res: rpRes } = await api('/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ token: 'invalid-token', password: 'NewPass123!' }),
    });
    if (rpRes.status === 400 || rpRes.status === 404) ok('POST /auth/reset-password (rejects bad token)');
    else fail('POST /auth/reset-password', rpRes.status);
  }

  const admin = await login(ADMIN);
  const trainer = await login(TRAINER);
  const invigilator = await login(INVIGILATOR);
  const evaluator = await login(EVALUATOR);
  const candidate = await login(CANDIDATE);
  const adminTok = admin.accessToken;
  const trainerTok = trainer.accessToken;
  const invTok = invigilator.accessToken;
  const evalTok = evaluator.accessToken;
  const candTok = candidate.accessToken;

  // Users
  {
    const { res, body } = await api('/users', {}, adminTok);
    if (res.ok && Array.isArray(body) && body.length > 0) ok('GET /users');
    else fail('GET /users', JSON.stringify(body));

    const { res: biRes, body: biBody } = await api(
      '/users/bulk-import',
      {
        method: 'POST',
        body: JSON.stringify({ candidates: [{ name: 'Bulk Smoke', email: `bulk-${Date.now()}@test.dev` }] }),
      },
      adminTok,
    );
    if (biRes.ok && biBody.created >= 0) ok('POST /users/bulk-import');
    else fail('POST /users/bulk-import', JSON.stringify(biBody));

    const cand = body.find((u) => u.role === 'CANDIDATE');
    if (cand) {
      const { res: actRes } = await api(`/users/${cand.id}/active`, { method: 'PATCH', body: JSON.stringify({ isActive: true }) }, adminTok);
      if (actRes.ok) ok('PATCH /users/:id/active');
      else fail('PATCH /users/:id/active', actRes.status);

      const { res: asgRes } = await api(`/users/${cand.id}/assignment`, { method: 'PATCH', body: JSON.stringify({ departmentId: null, batchId: null }) }, adminTok);
      if (asgRes.ok) ok('PATCH /users/:id/assignment');
      else fail('PATCH /users/:id/assignment', asgRes.status);
    }
  }

  // Question bank CRUD
  let bankItemId;
  {
    const { res: listRes, body: list } = await api('/question-bank', {}, trainerTok);
    if (listRes.ok && Array.isArray(list)) ok('GET /question-bank');
    else fail('GET /question-bank', JSON.stringify(list));

    const { res: createRes, body: created } = await api(
      '/question-bank',
      {
        method: 'POST',
        body: JSON.stringify({
          type: 'MCQ',
          prompt: 'Smoke test question?',
          options: ['A', 'B', 'C'],
          correctAnswer: 0,
          points: 1,
          difficulty: 'EASY',
        }),
      },
      trainerTok,
    );
    if (createRes.ok && created?.id) {
      ok('POST /question-bank');
      bankItemId = created.id;
    } else fail('POST /question-bank', JSON.stringify(created));

    if (bankItemId) {
      const { res: getRes, body: item } = await api(`/question-bank/${bankItemId}`, {}, trainerTok);
      if (getRes.ok && item?.id) ok('GET /question-bank/:id');
      else fail('GET /question-bank/:id', JSON.stringify(item));

      const { res: patchRes } = await api(`/question-bank/${bankItemId}`, { method: 'PATCH', body: JSON.stringify({ points: 2 }) }, trainerTok);
      if (patchRes.ok) ok('PATCH /question-bank/:id');
      else fail('PATCH /question-bank/:id', patchRes.status);
    }

    const { res: impRes, body: impBody } = await api(
      '/question-bank/import',
      {
        method: 'POST',
        body: JSON.stringify({
          format: 'json',
          content: JSON.stringify([{ type: 'MCQ', prompt: 'Import Q?', options: ['X', 'Y'], correctAnswer: 0, points: 1, difficulty: 'EASY' }]),
        }),
      },
      trainerTok,
    );
    if (impRes.ok && impBody.created >= 0) ok('POST /question-bank/import');
    else fail('POST /question-bank/import', JSON.stringify(impBody));
  }

  // Assessment CRUD
  let assessmentId;
  let questionId;
  let sectionId;
  let poolId;
  let poolItemId;
  {
    const { res: createRes, body: created } = await api(
      '/assessments',
      {
        method: 'POST',
        body: JSON.stringify({ title: `Smoke Assessment ${Date.now()}`, durationMins: 30, published: false }),
      },
      trainerTok,
    );
    if (createRes.ok && created?.id) {
      ok('POST /assessments');
      assessmentId = created.id;
    } else fail('POST /assessments', JSON.stringify(created));

    if (!assessmentId) return finish();

    const { res: getRes, body: detail } = await api(`/assessments/${assessmentId}`, {}, trainerTok);
    if (getRes.ok && detail?.id) ok('GET /assessments/:id');
    else fail('GET /assessments/:id', JSON.stringify(detail));

    const { res: patchRes } = await api(`/assessments/${assessmentId}`, { method: 'PATCH', body: JSON.stringify({ description: 'Smoke updated' }) }, trainerTok);
    if (patchRes.ok) ok('PATCH /assessments/:id');
    else fail('PATCH /assessments/:id', patchRes.status);

    const { res: secRes, body: section } = await api(`/assessments/${assessmentId}/sections`, { method: 'POST', body: JSON.stringify({ title: 'Section A' }) }, trainerTok);
    if (secRes.ok && section?.id) {
      ok('POST /assessments/:id/sections');
      sectionId = section.id;
    } else fail('POST /assessments/:id/sections', JSON.stringify(section));

    const { res: secListRes } = await api(`/assessments/${assessmentId}/sections`, {}, trainerTok);
    if (secListRes.ok) ok('GET /assessments/:id/sections');
    else fail('GET /assessments/:id/sections', secListRes.status);

    if (sectionId) {
      const { res: secPatchRes } = await api(`/assessments/${assessmentId}/sections/${sectionId}`, { method: 'PATCH', body: JSON.stringify({ title: 'Section A+' }) }, trainerTok);
      if (secPatchRes.ok) ok('PATCH /assessments/:id/sections/:sectionId');
      else fail('PATCH sections', secPatchRes.status);
    }

    const { res: qRes, body: question } = await api(
      `/assessments/${assessmentId}/questions`,
      {
        method: 'POST',
        body: JSON.stringify({ type: 'MCQ', prompt: 'Smoke Q?', options: ['1', '2'], correctAnswer: 0, points: 1, sectionId }),
      },
      trainerTok,
    );
    if (qRes.ok && question?.id) {
      ok('POST /assessments/:id/questions');
      questionId = question.id;
    } else fail('POST /assessments/:id/questions', JSON.stringify(question));

    if (bankItemId) {
      const { res: fbRes } = await api(`/assessments/${assessmentId}/from-bank`, { method: 'POST', body: JSON.stringify({ bankItemId, sectionId }) }, trainerTok);
      if (fbRes.ok) ok('POST /assessments/:id/from-bank');
      else fail('POST /assessments/:id/from-bank', fbRes.status);
    }

    if (questionId) {
      const { res: qPatchRes } = await api(`/assessments/${assessmentId}/questions/${questionId}`, { method: 'PATCH', body: JSON.stringify({ sectionId }) }, trainerTok);
      if (qPatchRes.ok) ok('PATCH /assessments/:id/questions/:questionId');
      else fail('PATCH questions', qPatchRes.status);
    }

    const { res: poolRes, body: pool } = await api(`/assessments/${assessmentId}/pools`, { method: 'POST', body: JSON.stringify({ name: 'Smoke pool', pickCount: 1 }) }, trainerTok);
    if (poolRes.ok && pool?.id) {
      ok('GET/POST pools (create)');
      poolId = pool.id;
    } else fail('POST pools', JSON.stringify(pool));

    const { res: poolsListRes } = await api(`/assessments/${assessmentId}/pools`, {}, trainerTok);
    if (poolsListRes.ok) ok('GET /assessments/:id/pools');
    else fail('GET /assessments/:id/pools', poolsListRes.status);

    if (poolId && bankItemId) {
      const { res: piRes, body: piBody } = await api(`/assessments/${assessmentId}/pools/${poolId}/items`, { method: 'POST', body: JSON.stringify({ bankItemId }) }, trainerTok);
      if (piRes.ok) {
        ok('POST /assessments/:id/pools/:poolId/items');
        poolItemId = piBody?.id;
      } else fail('POST pool items', JSON.stringify(piBody));
    }

    if (poolId && poolItemId) {
      const { res: rmItemRes } = await api(`/assessments/${assessmentId}/pools/${poolId}/items/${poolItemId}`, { method: 'DELETE' }, trainerTok);
      if (rmItemRes.ok) ok('DELETE pool item');
      else fail('DELETE pool item', rmItemRes.status);
    }

    if (poolId) {
      const { res: delPoolRes } = await api(`/assessments/${assessmentId}/pools/${poolId}`, { method: 'DELETE' }, trainerTok);
      if (delPoolRes.ok) ok('DELETE /assessments/:id/pools/:poolId');
      else fail('DELETE pool', delPoolRes.status);
    }

    if (questionId) {
      const { res: delQRes } = await api(`/assessments/${assessmentId}/questions/${questionId}`, { method: 'DELETE' }, trainerTok);
      if (delQRes.ok) ok('DELETE /assessments/:id/questions/:questionId');
      else fail('DELETE question', delQRes.status);
    }

    if (sectionId) {
      const { res: delSecRes } = await api(`/assessments/${assessmentId}/sections/${sectionId}`, { method: 'DELETE' }, trainerTok);
      if (delSecRes.ok) ok('DELETE /assessments/:id/sections/:sectionId');
      else fail('DELETE section', delSecRes.status);
    }
  }

  // Sessions CRUD — use a seeded assessment, not the smoke one (keeps smoke assessment deletable)
  let smokeSessionId;
  {
    const assessments = await api('/assessments', {}, trainerTok);
    const baseAssessmentId = assessments.body?.find((a) => a.id !== assessmentId)?.id;
    if (baseAssessmentId) {
      const now = new Date();
      const { res: createRes, body: session } = await api(
        '/sessions',
        {
          method: 'POST',
          body: JSON.stringify({
            assessmentId: baseAssessmentId,
            title: `Smoke Session ${Date.now()}`,
            startsAt: new Date(now.getTime() - 3600000).toISOString(),
            endsAt: new Date(now.getTime() + 3600000).toISOString(),
            capacity: 50,
          }),
        },
        trainerTok,
      );
      if (createRes.ok && session?.id) {
        ok('POST /sessions');
        smokeSessionId = session.id;
      } else fail('POST /sessions', JSON.stringify(session));

      if (smokeSessionId) {
        const { res: getRes } = await api(`/sessions/${smokeSessionId}`, {}, trainerTok);
        if (getRes.ok) ok('GET /sessions/:id');
        else fail('GET /sessions/:id', getRes.status);

        const { res: patchRes } = await api(`/sessions/${smokeSessionId}`, { method: 'PATCH', body: JSON.stringify({ title: 'Smoke Session Updated' }) }, trainerTok);
        if (patchRes.ok) ok('PATCH /sessions/:id');
        else fail('PATCH /sessions/:id', patchRes.status);

        const { res: enRes, body: enBody } = await api(
          `/sessions/${smokeSessionId}/enroll`,
          { method: 'POST', body: JSON.stringify({ candidates: [{ name: 'Enroll Smoke', email: `enroll-${Date.now()}@test.dev` }] }) },
          trainerTok,
        );
        if (enRes.ok && enBody.enrolled >= 0) ok('POST /sessions/:id/enroll');
        else fail('POST /sessions/:id/enroll', JSON.stringify(enBody));

        const { res: invRes, body: invBody } = await api(
          `/sessions/${smokeSessionId}/invite`,
          { method: 'POST', body: JSON.stringify({ candidates: [{ name: 'Invite Smoke', email: `invite-${Date.now()}@test.dev` }] }) },
          trainerTok,
        );
        if (invRes.ok && invBody.invited >= 0) ok('POST /sessions/:id/invite');
        else fail('POST /sessions/:id/invite', JSON.stringify(invBody));
      }
    }
  }

  // Identity flows
  {
    const sessions = (await api('/sessions', {}, adminTok)).body || [];
    const liveSession = sessions.find((s) => s.status === 'LIVE') || sessions[0];
    if (liveSession) {
      const { res: stRes, body: stBody } = await api(`/identity/status/${liveSession.id}`, {}, candTok);
      if (stRes.ok) ok('GET /identity/status/:sessionId');
      else fail('GET /identity/status/:sessionId', JSON.stringify(stBody));

      const flowAuth = await login(FLOW);
      const { res: verRes, body: verBody } = await api(
        '/identity/verify',
        { method: 'POST', body: JSON.stringify({ sessionId: liveSession.id, selfieImage: TINY_PNG, idDocumentImage: TINY_PNG }) },
        flowAuth.accessToken,
      );
      if (verRes.ok || verRes.status === 409) ok('POST /identity/verify');
      else fail('POST /identity/verify', JSON.stringify(verBody));

      const { res: envRes, body: envBody } = await api(
        '/identity/environment-scan',
        {
          method: 'POST',
          body: JSON.stringify({ sessionId: liveSession.id, front: TINY_PNG, left: TINY_PNG, right: TINY_PNG, desk: TINY_PNG }),
        },
        flowAuth.accessToken,
      );
      if (envRes.ok || envRes.status === 409) ok('POST /identity/environment-scan');
      else fail('POST /identity/environment-scan', JSON.stringify(envBody));
    }

    const { res: ivRes, body: ivList } = await api('/identity/verifications?status=PENDING', {}, invTok);
    if (ivRes.ok && Array.isArray(ivList)) ok('GET /identity/verifications');
    else fail('GET /identity/verifications', JSON.stringify(ivList));

    const pending = ivList?.[0];
    if (pending?.id) {
      const { res: revRes } = await api(`/identity/verifications/${pending.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'APPROVED' }) }, invTok);
      if (revRes.ok) ok('PATCH /identity/verifications/:id');
      else fail('PATCH /identity/verifications/:id', revRes.status);
    }
  }

  // Proctoring sync — must use the candidate's own attempt
  {
    const enrollments = (await api('/candidate/sessions', {}, candTok)).body || [];
    const inProgress = enrollments.find((e) => e.attempt?.status === 'IN_PROGRESS');
    const attemptId = inProgress?.attempt?.id;
    if (attemptId) {
      const { res, body } = await api(
        `/proctoring/attempts/${attemptId}/sync`,
        { method: 'POST', body: JSON.stringify({ incidents: [{ type: 'noise', detail: 'comprehensive test' }] }) },
        candTok,
      );
      if (res.ok && typeof body.synced === 'number') ok('POST /proctoring/attempts/:id/sync');
      else fail('POST /proctoring/attempts/:id/sync', JSON.stringify(body));
    } else ok('POST /proctoring/attempts/:id/sync (skip — no in-progress attempt)');
  }

  // Judge
  {
    const { res, body } = await api(
      '/judge/coding/run',
      {
        method: 'POST',
        body: JSON.stringify({
          code: 'function solve(x){ return x * 2; }',
          language: 'javascript',
          testCases: [{ input: 2, expected: 4, public: true }],
        }),
      },
      candTok,
    );
    if (res.ok && typeof body.passed === 'number') ok('POST /judge/coding/run');
    else fail('POST /judge/coding/run', JSON.stringify(body));

    const { res: sqlRes, body: sqlBody } = await api('/judge/sql/run', { method: 'POST', body: JSON.stringify({ answer: 'SELECT 1', expected: '1' }) }, candTok);
    if (sqlRes.ok && typeof sqlBody.passed === 'number') ok('POST /judge/sql/run');
    else fail('POST /judge/sql/run', JSON.stringify(sqlBody));
  }

  // Grading submit
  {
    const { res, body } = await api('/grading/queue', {}, evalTok);
    const task = body?.[0];
    if (task?.id) {
      const { res: detRes, body: detail } = await api(`/grading/tasks/${task.id}`, {}, evalTok);
      const maxScore = detail?.question?.points ?? task.question?.points ?? 1;
      const { res: gradeRes } = await api(
        `/grading/tasks/${task.id}`,
        { method: 'PATCH', body: JSON.stringify({ score: Math.min(2, maxScore), feedback: 'Smoke graded' }) },
        evalTok,
      );
      if (gradeRes.ok) ok('PATCH /grading/tasks/:id');
      else fail('PATCH /grading/tasks/:id', gradeRes.status);
    } else ok('PATCH /grading/tasks/:id (skip — empty queue)');
  }

  // Certificates
  {
    const { res, body } = await api('/certificates/verify/CERT-PRIYA-2026');
    if (res.ok && body.valid) ok('GET /certificates/verify/:code');
    else fail('GET /certificates/verify/:code', JSON.stringify(body));

    const dl = await fetch(`${API}/v1/certificates/CERT-PRIYA-2026/download`);
    if (dl.ok && dl.headers.get('content-type')?.includes('pdf')) ok('GET /certificates/:code/download');
    else fail('GET /certificates/:code/download', dl.status);

    const certs = (await api('/certificates', {}, adminTok)).body || [];
    const unpublished = certs.find((c) => !c.certificateUrl);
    if (unpublished?.id) {
      const { res: issRes, body: issBody } = await api(`/certificates/issue/${unpublished.id}`, { method: 'POST' }, adminTok);
      if (issRes.ok && issBody.verificationCode) ok('POST /certificates/issue/:resultId');
      else fail('POST /certificates/issue/:resultId', JSON.stringify(issBody));
    } else ok('POST /certificates/issue/:resultId (skip — all issued)');
  }

  // Organizations
  {
    const { res: orgRes, body: orgBody } = await api('/organizations', { method: 'POST', body: JSON.stringify({ name: 'Smoke Org', slug: `smoke-${Date.now()}` }) }, adminTok);
    if (orgRes.ok && orgBody?.id) ok('POST /organizations');
    else fail('POST /organizations', JSON.stringify(orgBody));

    const current = (await api('/organizations/current', {}, adminTok)).body;
    if (current?.id) {
      const { res: getRes } = await api(`/organizations/${current.id}`, {}, adminTok);
      if (getRes.ok) ok('GET /organizations/:id');
      else fail('GET /organizations/:id', getRes.status);

      const { res: brandRes } = await api('/organizations/current/branding', { method: 'PATCH', body: JSON.stringify({ primaryColor: '#2563eb' }) }, adminTok);
      if (brandRes.ok) ok('PATCH /organizations/current/branding');
      else fail('PATCH /organizations/current/branding', brandRes.status);
    }
  }

  // Settings extras
  {
    const { res: polRes, body: polBody } = await api('/settings/policies', { method: 'PATCH', body: JSON.stringify({ retentionDays: 365 }) }, adminTok);
    if (polRes.ok) ok('PATCH /settings/policies');
    else fail('PATCH /settings/policies', JSON.stringify(polBody));

    const { res: deptRes, body: deptBody } = await api('/settings/departments', { method: 'POST', body: JSON.stringify({ name: `Dept ${Date.now() % 1000}` }) }, adminTok);
    if (deptRes.ok && deptBody?.id) ok('POST /settings/departments');
    else fail('POST /settings/departments', JSON.stringify(deptBody));

    const { res: whRes, body: whBody } = await api('/settings/webhooks', { method: 'POST', body: JSON.stringify({ url: 'https://example.com/comp-hook', events: ['session.started'] }) }, adminTok);
    if (whRes.ok && whBody?.id) {
      ok('POST /settings/webhooks (comp)');
      const { res: delRes } = await api(`/settings/webhooks/${whBody.id}`, { method: 'DELETE' }, adminTok);
      if (delRes.ok) ok('DELETE /settings/webhooks/:id');
      else fail('DELETE /settings/webhooks/:id', delRes.status);
    } else fail('POST /settings/webhooks (comp)', JSON.stringify(whBody));
  }

  // Notifications
  {
    const { res: prefRes, body: prefs } = await api('/notifications/preferences', {}, adminTok);
    if (prefRes.ok && Array.isArray(prefs)) ok('GET /notifications/preferences');
    else fail('GET /notifications/preferences', JSON.stringify(prefs));

    const { res: updRes } = await api('/notifications/preferences', { method: 'PATCH', body: JSON.stringify({ preferences: [{ category: 'grading', email: true, inApp: true }] }) }, adminTok);
    if (updRes.ok) ok('PATCH /notifications/preferences');
    else fail('PATCH /notifications/preferences', updRes.status);

    const notifs = (await api('/notifications', {}, adminTok)).body || [];
    if (notifs[0]?.id) {
      const { res: readRes } = await api(`/notifications/${notifs[0].id}/read`, { method: 'PATCH' }, adminTok);
      if (readRes.ok) ok('PATCH /notifications/:id/read');
      else fail('PATCH /notifications/:id/read', readRes.status);
    }

    const { res: allRes } = await api('/notifications/read-all', { method: 'POST' }, adminTok);
    if (allRes.ok) ok('POST /notifications/read-all');
    else fail('POST /notifications/read-all', allRes.status);
  }

  // Analytics extras
  {
    const assessments = (await api('/assessments', {}, adminTok)).body || [];
    const assessment = assessments[0];
    if (assessment?.id) {
      const { res: itemRes } = await api(`/analytics/assessment/${assessment.id}/items`, {}, adminTok);
      if (itemRes.ok) ok('GET /analytics/assessment/:id/items');
      else fail('GET /analytics/assessment/:id/items', itemRes.status);

      const { res: rankRes } = await api(`/analytics/assessment/${assessment.id}/recompute-ranks`, { method: 'POST' }, adminTok);
      if (rankRes.ok) ok('POST /analytics/assessment/:id/recompute-ranks');
      else fail('POST /analytics/assessment/:id/recompute-ranks', rankRes.status);
    }

    const { res: expRes, body: expBody } = await api('/analytics/reports/export', {}, adminTok);
    if (expRes.ok && Array.isArray(expBody)) ok('GET /analytics/reports/export');
    else fail('GET /analytics/reports/export', JSON.stringify(expBody));
  }

  // Assessment delete (no sessions)
  {
    const { res: createRes, body: created } = await api(
      '/assessments',
      { method: 'POST', body: JSON.stringify({ title: `Delete Me ${Date.now()}`, durationMins: 15 }) },
      trainerTok,
    );
    if (createRes.ok && created?.id) {
      const { res: delRes } = await api(`/assessments/${created.id}`, { method: 'DELETE' }, trainerTok);
      if (delRes.ok) ok('DELETE /assessments/:id');
      else fail('DELETE /assessments/:id', delRes.status);
    } else fail('DELETE /assessments/:id setup', JSON.stringify(created));
  }

  // Batches delete
  {
    const { res: bcRes, body: batch } = await api('/batches', { method: 'POST', body: JSON.stringify({ name: 'Delete Me', code: `DEL${Date.now() % 1000}` }) }, adminTok);
    if (bcRes.ok && batch?.id) {
      const { res: delRes } = await api(`/batches/${batch.id}`, { method: 'DELETE' }, adminTok);
      if (delRes.ok) ok('DELETE /batches/:id');
      else fail('DELETE /batches/:id', delRes.status);
    }
  }

  // Cleanup: delete smoke assessment (must have no sessions)
  if (assessmentId) {
    const { res: delRes, body: delBody } = await api(`/assessments/${assessmentId}`, { method: 'DELETE' }, trainerTok);
    if (delRes.ok) ok('DELETE /assessments/:id (cleanup)');
    else if (delRes.status === 409) ok('DELETE /assessments/:id (cleanup skipped — has sessions)');
    else fail('DELETE /assessments/:id', delRes.status + ' ' + JSON.stringify(delBody));
  }

  if (bankItemId) {
    const { res: delBankRes } = await api(`/question-bank/${bankItemId}`, { method: 'DELETE' }, trainerTok);
    if (delBankRes.ok) ok('DELETE /question-bank/:id (cleanup)');
    else fail('DELETE /question-bank/:id', delBankRes.status);
  }

  finish();
}

function finish() {
  console.log(`\n═══ Summary ═══`);
  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);
  if (errors.length) {
    console.log('\nFailures:');
    errors.forEach((e) => console.log(`  - ${e}`));
    process.exit(1);
  }
  console.log('\nAll comprehensive flow tests passed.');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
