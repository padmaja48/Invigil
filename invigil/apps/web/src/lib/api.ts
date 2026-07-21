/** Same-origin proxy in the browser avoids CORS when using 127.0.0.1 or a hostname. */
function apiBase() {
  if (typeof window !== 'undefined') return '/api';
  return process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:4000';
}

export type AuthUser = {
  id: string;
  name: string;
  email: string;
  role: string;
  organizationId?: string | null;
};

export type AuthResponse = {
  accessToken: string;
  refreshToken: string;
  user: AuthUser;
};

function headers(token?: string) {
  const h: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) h.Authorization = `Bearer ${token}`;
  return h;
}

const AUTH_STORAGE_KEY = 'invigil_auth';
const AUTH_REFRESHED_EVENT = 'invigil_auth_refreshed';

async function refreshAccessToken() {
  if (typeof window === 'undefined') return null;
  const raw = localStorage.getItem(AUTH_STORAGE_KEY);
  if (!raw) return null;
  try {
    const stored = JSON.parse(raw) as { refreshToken?: string; user?: AuthUser };
    if (!stored.refreshToken) return null;
    const res = await fetch(`${apiBase()}/v1/auth/refresh`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ refreshToken: stored.refreshToken }),
    });
    if (!res.ok) return null;
    const refreshed = (await res.json()) as AuthResponse;
    localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(refreshed));
    window.dispatchEvent(new CustomEvent(AUTH_REFRESHED_EVENT, { detail: refreshed }));
    return refreshed.accessToken;
  } catch {
    return null;
  }
}

async function request<T>(path: string, init?: RequestInit, token?: string): Promise<T> {
  const res = await fetch(`${apiBase()}/v1${path}`, { ...init, headers: { ...headers(token), ...init?.headers } });
  if (res.status === 401 && token && path !== '/auth/refresh') {
    const refreshedToken = await refreshAccessToken();
    if (refreshedToken) {
      const retry = await fetch(`${apiBase()}/v1${path}`, {
        ...init,
        headers: { ...headers(refreshedToken), ...init?.headers },
      });
      if (retry.ok) return retry.json();
      const retryErr = await retry.json().catch(() => ({ message: retry.statusText }));
      throw new Error(retryErr.message || 'Request failed');
    }
    if (typeof window !== 'undefined') {
      localStorage.removeItem(AUTH_STORAGE_KEY);
      window.dispatchEvent(new CustomEvent(AUTH_REFRESHED_EVENT));
    }
    throw new Error('Session expired. Please sign in again.');
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({ message: res.statusText }));
    throw new Error(err.message || 'Request failed');
  }
  return res.json();
}

export const api = {
  login: (email: string, password: string) =>
    request<AuthResponse>('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
  registerOrganization: (data: { orgName: string; adminEmail: string; adminPassword: string; orgSlug: string }) =>
    request<{ organization: OrganizationDetail; admin: { id: string; email: string; role: string }; verificationEmailSent: boolean }>(
      '/auth/register',
      { method: 'POST', body: JSON.stringify(data) },
    ),
  forgotPassword: (email: string) =>
    request<{ sent: boolean }>('/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) }),
  resetPassword: (token: string, password: string) =>
    request<{ reset: boolean }>('/auth/reset-password', { method: 'POST', body: JSON.stringify({ token, password }) }),
  requestOtp: (email: string) =>
    request<{ sent: boolean }>('/auth/otp/request', { method: 'POST', body: JSON.stringify({ email }) }),
  verifyOtp: (email: string, code: string) =>
    request<AuthResponse>('/auth/otp/verify', { method: 'POST', body: JSON.stringify({ email, code }) }),
  loginGoogle: (data: { credential?: string; email?: string; name?: string; googleId?: string }) =>
    request<AuthResponse>('/auth/google', { method: 'POST', body: JSON.stringify(data) }),
  me: (token: string) => request<{ user: AuthUser }>('/auth/me', {}, token).then((r) => r.user),
  mySessions: (token: string) => request<unknown[]>('/candidate/sessions', {}, token),
  myResults: (token: string) => request<unknown[]>('/candidate/results', {}, token),
  startAttempt: (token: string, sessionId: string, precheck?: object) =>
    request<ExamStart>(`/attempts/sessions/${sessionId}/start`, { method: 'POST', body: JSON.stringify({ precheck }) }, token),
  identityStatus: (token: string, sessionId: string) =>
    request<IdentityStatus>(`/identity/status/${sessionId}`, {}, token),
  verifyIdentity: (token: string, data: { sessionId: string; selfieImage: string; idDocumentImage: string }) =>
    request<IdentityVerification>('/identity/verify', { method: 'POST', body: JSON.stringify(data) }, token),
  submitEnvironmentScan: (token: string, data: { sessionId: string; front: string; left: string; right: string; desk: string }) =>
    request<EnvironmentScan>('/identity/environment-scan', { method: 'POST', body: JSON.stringify(data) }, token),
  identityVerifications: (token: string, status = 'PENDING') =>
    request<IdentityVerification[]>(`/identity/verifications?status=${encodeURIComponent(status)}`, {}, token),
  reviewIdentityVerification: (token: string, id: string, data: { status: 'APPROVED' | 'REJECTED'; rejectionReason?: string }) =>
    request<IdentityVerification>(`/identity/verifications/${id}`, { method: 'PATCH', body: JSON.stringify(data) }, token),
  saveAnswers: (token: string, attemptId: string, answers: Record<string, unknown>) =>
    request<{ ok: boolean }>(`/attempts/${attemptId}/answers`, { method: 'PATCH', body: JSON.stringify({ answers }) }, token),
  submit: (token: string, attemptId: string) =>
    request<unknown>(`/attempts/${attemptId}/submit`, { method: 'POST' }, token),
  sessionAnalytics: (token: string, sessionId: string) =>
    request<SessionAnalytics>(`/analytics/session/${sessionId}`, {}, token),
  proctorEvent: (
    token: string,
    attemptId: string,
    type: string,
    detail?: string,
    evidence?: string,
    evidenceMeta?: Record<string, unknown>,
    audioEvidence?: string,
  ) =>
    request<unknown>('/proctoring/events', {
      method: 'POST',
      body: JSON.stringify({ attemptId, type, detail, evidence, evidenceMeta, audioEvidence }),
    }, token),
  syncProctorEvents: (
    token: string,
    attemptId: string,
    incidents: { type: string; detail?: string; evidence?: string; evidenceMeta?: Record<string, unknown>; audioEvidence?: string }[],
  ) =>
    request<{ synced: number }>(`/proctoring/attempts/${attemptId}/sync`, { method: 'POST', body: JSON.stringify({ incidents }) }, token),
  assessments: (token: string) => request<AssessmentSummary[]>('/assessments', {}, token),
  assessment: (token: string, id: string) => request<AssessmentDetail>(`/assessments/${id}`, {}, token),
  createAssessment: (token: string, data: AssessmentInput & { title: string }) =>
    request<AssessmentSummary>('/assessments', { method: 'POST', body: JSON.stringify(data) }, token),
  updateAssessment: (token: string, id: string, data: AssessmentInput) =>
    request<AssessmentSummary>(`/assessments/${id}`, { method: 'PATCH', body: JSON.stringify(data) }, token),
  deleteAssessment: (token: string, id: string) =>
    request<{ deleted: boolean }>(`/assessments/${id}`, { method: 'DELETE' }, token),
  addFromBank: (token: string, assessmentId: string, bankItemId: string, sectionId?: string | null) =>
    request<unknown>(`/assessments/${assessmentId}/from-bank`, { method: 'POST', body: JSON.stringify({ bankItemId, sectionId }) }, token),
  createQuestion: (token: string, assessmentId: string, data: CreateQuestionInput) =>
    request<unknown>(`/assessments/${assessmentId}/questions`, { method: 'POST', body: JSON.stringify(data) }, token),
  updateQuestion: (token: string, assessmentId: string, questionId: string, data: { sectionId?: string | null }) =>
    request<unknown>(`/assessments/${assessmentId}/questions/${questionId}`, { method: 'PATCH', body: JSON.stringify(data) }, token),
  removeQuestion: (token: string, assessmentId: string, questionId: string) =>
    request<{ deleted: boolean }>(`/assessments/${assessmentId}/questions/${questionId}`, { method: 'DELETE' }, token),
  sections: (token: string, assessmentId: string) =>
    request<AssessmentSection[]>(`/assessments/${assessmentId}/sections`, {}, token),
  createSection: (token: string, assessmentId: string, data: { title: string; durationMins?: number | null; instructions?: string | null; orderIndex?: number }) =>
    request<AssessmentSection>(`/assessments/${assessmentId}/sections`, { method: 'POST', body: JSON.stringify(data) }, token),
  updateSection: (token: string, assessmentId: string, sectionId: string, data: Partial<{ title: string; durationMins: number | null; instructions: string | null; orderIndex: number }>) =>
    request<AssessmentSection>(`/assessments/${assessmentId}/sections/${sectionId}`, { method: 'PATCH', body: JSON.stringify(data) }, token),
  deleteSection: (token: string, assessmentId: string, sectionId: string) =>
    request<{ deleted: boolean }>(`/assessments/${assessmentId}/sections/${sectionId}`, { method: 'DELETE' }, token),
  createPool: (token: string, assessmentId: string, data: { name: string; pickCount?: number }) =>
    request<QuestionPool>(`/assessments/${assessmentId}/pools`, { method: 'POST', body: JSON.stringify(data) }, token),
  addPoolItem: (token: string, assessmentId: string, poolId: string, bankItemId: string) =>
    request<unknown>(`/assessments/${assessmentId}/pools/${poolId}/items`, { method: 'POST', body: JSON.stringify({ bankItemId }) }, token),
  deletePool: (token: string, assessmentId: string, poolId: string) =>
    request<{ deleted: boolean }>(`/assessments/${assessmentId}/pools/${poolId}`, { method: 'DELETE' }, token),
  removePoolItem: (token: string, assessmentId: string, poolId: string, itemId: string) =>
    request<{ deleted: boolean }>(`/assessments/${assessmentId}/pools/${poolId}/items/${itemId}`, { method: 'DELETE' }, token),
  createSession: (token: string, data: { assessmentId: string; title: string; startsAt: string; endsAt: string; capacity?: number }) =>
    request<SessionRow>('/sessions', { method: 'POST', body: JSON.stringify(data) }, token),
  updateSession: (token: string, id: string, data: Partial<{ title: string; startsAt: string; endsAt: string; capacity: number; concurrentLimit: number; timezone: string; releaseResults: string; proctorRatio: string }>) =>
    request<SessionRow>(`/sessions/${id}`, { method: 'PATCH', body: JSON.stringify(data) }, token),
  inviteSession: (token: string, id: string, data: { candidates: { name?: string; email: string }[]; message?: string }) =>
    request<{ queued?: boolean; jobId?: string; count?: number; invited: number; enrolled: number; created: number; skipped: number; errors: string[] }>(`/sessions/${id}/invite`, { method: 'POST', body: JSON.stringify(data) }, token),
  gradingQueue: (token: string) => request<GradingTaskRow[]>('/grading/queue', {}, token),
  gradingTask: (token: string, id: string) => request<GradingTaskDetail>(`/grading/tasks/${id}`, {}, token),
  submitGrade: (token: string, taskId: string, score: number, feedback?: string) =>
    request<unknown>(`/grading/tasks/${taskId}`, { method: 'PATCH', body: JSON.stringify({ score, feedback }) }, token),
  sessions: (token: string) => request<unknown[]>('/sessions', {}, token),
  sessionLive: (token: string, sessionId: string) => request<LiveSession>(`/sessions/${sessionId}/live`, {}, token),
  questionBank: (token: string, type?: string, q?: string) =>
    request<QuestionBankItem[]>(`/question-bank${type || q ? `?${new URLSearchParams({ ...(type ? { type } : {}), ...(q ? { q } : {}) }).toString()}` : ''}`, {}, token),
  createBankItem: (token: string, data: Partial<QuestionBankItem>) =>
    request<QuestionBankItem>('/question-bank', { method: 'POST', body: JSON.stringify(data) }, token),
  importQuestionBank: (token: string, data: { format: 'csv' | 'json' | 'xlsx'; content: string; filename?: string }) =>
    request<QuestionBankImportResult>('/question-bank/import', { method: 'POST', body: JSON.stringify(data) }, token),
  deleteBankItem: (token: string, id: string) =>
    request<{ deleted: boolean }>(`/question-bank/${id}`, { method: 'DELETE' }, token),
  users: (token: string, role?: string) =>
    request<CandidateUser[]>(`/users${role ? `?role=${role}` : ''}`, {}, token),
  bulkImport: (token: string, candidates: { name: string; email: string }[]) =>
    request<{ created: number; skipped: number; errors: string[] }>('/users/bulk-import', { method: 'POST', body: JSON.stringify({ candidates }) }, token),
  setUserActive: (token: string, id: string, isActive: boolean) =>
    request<{ id: string; isActive: boolean }>(`/users/${id}/active`, { method: 'PATCH', body: JSON.stringify({ isActive }) }, token),
  assignUser: (token: string, id: string, data: { departmentId?: string | null; batchId?: string | null }) =>
    request<unknown>(`/users/${id}/assignment`, { method: 'PATCH', body: JSON.stringify(data) }, token),
  batches: (token: string) => request<BatchRow[]>('/batches', {}, token),
  createBatch: (token: string, data: { name: string; code?: string; departmentId?: string }) =>
    request<BatchRow>('/batches', { method: 'POST', body: JSON.stringify(data) }, token),
  deleteBatch: (token: string, id: string) =>
    request<{ deleted: boolean }>(`/batches/${id}`, { method: 'DELETE' }, token),
  enrollSession: (token: string, sessionId: string, candidates: { name: string; email: string }[]) =>
    request<{ enrolled: number; created: number }>(`/sessions/${sessionId}/enroll`, { method: 'POST', body: JSON.stringify({ candidates }) }, token),
  analyticsOverview: (token: string) => request<AnalyticsOverview>('/analytics/overview', {}, token),
  assessmentItemAnalysis: (token: string, assessmentId: string) =>
    request<AssessmentItemAnalysis>(`/analytics/assessment/${assessmentId}/items`, {}, token),
  recomputeAssessmentRanks: (token: string, assessmentId: string) =>
    request<{ assessmentId: string; updated: number }>(`/analytics/assessment/${assessmentId}/recompute-ranks`, { method: 'POST' }, token),
  exportReport: (token: string) => request<ReportRow[]>('/analytics/reports/export', {}, token),
  runCoding: (token: string, code: string, testCases: TestCase[], publicOnly = true, language?: string) =>
    request<JudgeResult>('/judge/coding/run', { method: 'POST', body: JSON.stringify({ code, language, testCases, publicOnly }) }, token),
  runSql: (token: string, answer: string, expected: string) =>
    request<JudgeResult>('/judge/sql/run', { method: 'POST', body: JSON.stringify({ answer, expected }) }, token),
  intervene: (token: string, attemptId: string, action: string) =>
    request<InterveneResult>(`/proctoring/attempts/${attemptId}/intervene`, { method: 'POST', body: JSON.stringify({ action }) }, token),
  proctorSessionEvents: (token: string, sessionId: string) =>
    request<ProctorEventRow[]>(`/proctoring/sessions/${sessionId}/events`, {}, token),
  proctorEventDetail: (token: string, eventId: string) =>
    request<ProctorEventRow>(`/proctoring/events/${eventId}`, {}, token),
  precheckStatus: (token: string, sessionId: string) =>
    request<PrecheckStatus>(`/candidate/sessions/${sessionId}/precheck`, {}, token),
  submitPrecheck: (token: string, sessionId: string, data: PrecheckPayload) =>
    request<{ passed: boolean }>(`/candidate/sessions/${sessionId}/precheck`, { method: 'POST', body: JSON.stringify(data) }, token),
  joinWaitingRoom: (token: string, sessionId: string) =>
    request<{ status: string; sessionTitle?: string; startsAt?: string; admittedAt?: string | null; waitingRoomEnabled?: boolean }>(
      `/candidate/sessions/${sessionId}/waiting-room/join`,
      { method: 'POST' },
      token,
    ),
  waitingRoom: (token: string, sessionId: string) =>
    request<WaitingCandidate[]>(`/sessions/${sessionId}/waiting-room`, {}, token),
  admitCandidates: (token: string, sessionId: string, data: { candidateIds?: string[]; admitAll?: boolean }) =>
    request<{ admitted: number }>(`/sessions/${sessionId}/admit`, { method: 'POST', body: JSON.stringify(data) }, token),
  updateAccommodations: (
    token: string,
    sessionId: string,
    enrollmentId: string,
    data: { extraTimeMinutes?: number; extraTimePercent?: number; breaksAllowed?: boolean; cameraExempt?: boolean },
  ) =>
    request<unknown>(`/sessions/${sessionId}/enrollments/${enrollmentId}/accommodations`, { method: 'PATCH', body: JSON.stringify(data) }, token),
  sessionEvents: (token: string, sessionId: string) =>
    request<unknown[]>(`/proctoring/sessions/${sessionId}/events`, {}, token),
  notifications: (token: string) => request<NotificationRow[]>('/notifications', {}, token),
  notificationPreferences: (token: string) => request<NotificationPreference[]>('/notifications/preferences', {}, token),
  updateNotificationPreferences: (token: string, preferences: { category: string; email?: boolean; inApp?: boolean }[]) =>
    request<NotificationPreference[]>('/notifications/preferences', { method: 'PATCH', body: JSON.stringify({ preferences }) }, token),
  unreadNotifications: (token: string) => request<{ count: number }>('/notifications/unread-count', {}, token),
  markNotificationRead: (token: string, id: string) =>
    request<{ ok: boolean }>(`/notifications/${id}/read`, { method: 'PATCH' }, token),
  markAllNotificationsRead: (token: string) =>
    request<{ ok: boolean }>('/notifications/read-all', { method: 'POST' }, token),
  certificates: (token: string) => request<CertificateRow[]>('/certificates', {}, token),
  myCertificates: (token: string) => request<CertificateRow[]>('/certificates/mine', {}, token),
  issueCertificate: (token: string, resultId: string) =>
    request<IssuedCertificate>(`/certificates/issue/${resultId}`, { method: 'POST' }, token),
  verifyCertificate: (code: string) =>
    request<VerifiedCertificate>(`/certificates/verify/${code}`),
  organization: (token: string) => request<OrganizationDetail>('/organizations/current', {}, token),
  organizations: (token: string) => request<OrganizationDetail[]>('/organizations', {}, token),
  createOrganization: (token: string, data: { name: string; slug: string; primaryColor?: string }) =>
    request<OrganizationDetail>('/organizations', { method: 'POST', body: JSON.stringify(data) }, token),
  updateOrgBranding: (token: string, data: { primaryColor?: string; logoUrl?: string; name?: string }) =>
    request<OrganizationDetail>('/organizations/current/branding', { method: 'PATCH', body: JSON.stringify(data) }, token),
  settingsPolicies: (token: string) => request<OrgPolicies>('/settings/policies', {}, token),
  updateSettingsPolicies: (token: string, data: Partial<OrgPolicies>) =>
    request<OrgPolicies>('/settings/policies', { method: 'PATCH', body: JSON.stringify(data) }, token),
  webhooks: (token: string) => request<WebhookRow[]>('/settings/webhooks', {}, token),
  createWebhook: (token: string, data: { url: string; events: string[] }) =>
    request<WebhookRow>('/settings/webhooks', { method: 'POST', body: JSON.stringify(data) }, token),
  deleteWebhook: (token: string, id: string) =>
    request<{ deleted: boolean }>(`/settings/webhooks/${id}`, { method: 'DELETE' }, token),
  departments: (token: string) => request<DepartmentRow[]>('/settings/departments', {}, token),
  createDepartment: (token: string, name: string) =>
    request<DepartmentRow>('/settings/departments', { method: 'POST', body: JSON.stringify({ name }) }, token),
  auditLogs: (token: string) => request<AuditLogRow[]>('/settings/audit-logs', {}, token),
  webhookDeliveries: (token: string) => request<WebhookDeliveryRow[]>('/settings/webhooks/deliveries', {}, token),
};

export type ExamStart = {
  attemptId: string;
  endsAt: string;
  examTitle: string;
  status?: string;
  invigilatorWarnings?: number;
  broadcastWarningUsed?: boolean;
  questions: { id: string; type: string; prompt: string; options?: unknown; points: number }[];
  proctoringLevel: string;
  savedAnswers: Record<string, unknown>;
};

export type InterveneResult = {
  ok: true;
  action: string;
  by: string;
  message: string;
  feedback: string;
  attemptStatus: string;
  warningsUsed?: number;
  warningsRemaining?: number;
  autoSubmitted?: boolean;
  broadcastAlreadyUsed?: boolean;
};

export type IdentityStatus = {
  identity: { id: string; status: string; createdAt: string; rejectionReason?: string | null } | null;
  environmentScan: { id: string; status: string; createdAt: string } | null;
  requirements?: { requireIdentity: boolean; requireEnvironmentScan: boolean };
};

export type EnvironmentScan = {
  id: string;
  status: string;
  createdAt: string;
};

export type IdentityVerification = {
  id: string;
  status: string;
  createdAt: string;
  reviewedAt?: string | null;
  rejectionReason?: string | null;
  user?: { id: string; name: string; email: string };
  reviewer?: { id: string; name: string; email: string } | null;
  session?: { id: string; title: string; assessment: { title: string } };
  images?: { selfie: string; idDocument: string };
};

export type SessionAnalytics = {
  inProgress: number;
  submitted: number;
  paused?: number;
  flagged: number;
  total: number;
};

export type QuestionBankItem = {
  id: string;
  type: string;
  prompt: string;
  options?: unknown;
  correctAnswer?: unknown;
  points: number;
  difficulty: string;
  skill?: string;
  topic?: string;
  tags: string[];
  codeTemplate?: string;
  testCases?: unknown;
  sqlSchema?: string;
  createdAt: string;
};

export type QuestionBankImportResult = {
  total: number;
  created: number;
  failed: number;
  rows: { row: number; success: boolean; id?: string; prompt?: string; type?: string; error?: string }[];
};

export type CreateQuestionInput = {
  type: string;
  prompt: string;
  sectionId?: string | null;
  options?: unknown;
  correctAnswer?: unknown;
  points?: number;
  codeTemplate?: string;
  testCases?: unknown;
  sqlSchema?: string;
};

export type LockdownRules = {
  requireIdentity?: boolean;
  requireEnvironmentScan?: boolean;
  lockdownBrowser?: boolean;
  calculator?: boolean;
  openBook?: boolean;
  preventTabSwitch?: boolean;
  copyPasteBlocked?: boolean;
  fullScreen?: boolean;
  breaksAllowed?: boolean;
};

export type AssessmentInput = Partial<{
  title: string;
  description: string | null;
  durationMins: number;
  passingScore: number | null;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  negativeMarking: number;
  practiceMode: boolean;
  maxAttempts: number;
  proctoringLevel: string;
  lockdownRules: LockdownRules | null;
  languages: string[];
  published: boolean;
}>;

export type CandidateUser = {
  id: string;
  name: string;
  email: string;
  role: string;
  isActive: boolean;
  createdAt: string;
  departmentId?: string | null;
  batchId?: string | null;
  department?: { id: string; name: string } | null;
  batch?: { id: string; name: string; code?: string | null } | null;
  _count: { enrollments: number; attempts: number };
};

export type BatchRow = {
  id: string;
  name: string;
  code?: string | null;
  department?: { id: string; name: string } | null;
  _count: { users: number };
};

export type QuestionPool = {
  id: string;
  name: string;
  pickCount: number;
  items: { id: string; bankItem: { id: string; type: string; prompt: string; skill?: string; difficulty?: string } }[];
};

export type TestCase = { input: unknown; expected: unknown; public?: boolean };

export type JudgeResult = {
  mode?: 'vm' | 'docker';
  language?: string;
  passed: number;
  total: number;
  score: number;
  cases: { passed: boolean; input: unknown; expected: unknown; output?: unknown; error?: string; stdout?: string; stderr?: string; exitCode?: number | null; language?: string }[];
};

export type AnalyticsOverview = {
  assessments: number;
  sessions: number;
  candidates: number;
  integrityAlerts: number;
  avgScore: number;
  passRate: number;
  completionRate: number;
  scoreDistribution: { range: string; count: number }[];
  proctorBreakdown: { type: string; count: number }[];
  recentSubmissions: {
    id: string;
    candidate: string;
    assessment: string;
    score: number | null;
    maxScore: number | null;
    integrity: number;
    submittedAt: string | null;
    status: string;
  }[];
};

export type AssessmentItemAnalysis = {
  assessmentId: string;
  title: string;
  submittedAttempts: number;
  items: {
    questionId: string;
    orderIndex: number;
    type: string;
    prompt: string;
    points: number;
    attempts: number;
    answered: number;
    correct: number;
    percentCorrect: number | null;
    difficultyIndex: number | null;
    discriminationIndex: number | null;
    averageTimeSpentSeconds: number | null;
  }[];
};

export type ReportRow = {
  candidate: string;
  email: string;
  assessment: string;
  session: string;
  score: number | null;
  maxScore: number | null;
  integrity: number;
  status: string;
  submittedAt: string | null;
};

export type AssessmentSummary = {
  id: string;
  title: string;
  description?: string;
  durationMins: number;
  passingScore?: number | null;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  negativeMarking: number;
  practiceMode: boolean;
  maxAttempts: number;
  published: boolean;
  proctoringLevel: string;
  lockdownRules?: LockdownRules | null;
  languages: string[];
  _count: { questions: number; sections: number; sessions: number };
};

export type AssessmentSection = {
  id: string;
  title: string;
  durationMins?: number | null;
  instructions?: string | null;
  orderIndex: number;
  _count?: { questions: number };
};

export type AssessmentDetail = AssessmentSummary & {
  sections: AssessmentSection[];
  questions: {
    id: string;
    type: string;
    prompt: string;
    points: number;
    orderIndex: number;
    sectionId?: string | null;
    bankItem?: { difficulty?: string; skill?: string | null; topic?: string | null; tags?: string[] } | null;
  }[];
  pools?: QuestionPool[];
  sessions: SessionRow[];
};

export type SessionRow = {
  id: string;
  title: string;
  status: string;
  startsAt: string;
  endsAt: string;
  capacity: number;
  concurrentLimit: number;
  timezone?: string;
  releaseResults?: string;
  proctorRatio?: string;
  assessment?: { title: string };
  _count?: { enrollments: number };
};

export type GradingTaskRow = {
  id: string;
  status: string;
  question: { id: string; type: string; prompt: string; points: number };
  result: {
    attempt: {
      candidate: { name: string; email: string };
      session: { assessment: { title: string } };
      submittedAt: string | null;
    };
  };
};

export type GradingTaskDetail = GradingTaskRow & {
  answer?: { value: unknown; score: number | null; feedback: string | null };
};

export type LiveSession = {
  id: string;
  title: string;
  status: string;
  assessment: { title: string; durationMins: number };
  attempts: {
    id: string;
    status: string;
    integrityScore: number;
    startedAt: string | null;
    proctorMessage: string | null;
    candidate: { id: string; name: string; email: string };
    events: { id: string; type: string; reason: string; severity: string; evidenceUrl?: string | null }[];
    result: { totalScore: number | null; maxScore: number | null; status: string } | null;
  }[];
};

export type ProctorEventRow = {
  id: string;
  attemptId: string;
  type: string;
  severity: string;
  reason: string;
  detail?: string | null;
  evidenceUrl?: string | null;
  audioEvidenceUrl?: string | null;
  evidenceMeta?: { boxes?: { label: string; x: number; y: number; w: number; h: number; confidence?: number }[]; banner?: string; capturedAt?: string; eventType?: string } | null;
  aiScore?: number | null;
  createdAt: string;
  attempt?: { id: string; candidate: { id: string; name: string; email: string } };
};

export type PrecheckStatus = {
  passed: boolean;
  precheckAt?: string | null;
  requirePrecheck: boolean;
  waitingRoomEnabled: boolean;
  admittedAt?: string | null;
  sessionTitle?: string;
  startsAt?: string | null;
  accommodations?: {
    extraTimeMinutes: number;
    extraTimePercent: number;
    breaksAllowed: boolean;
    cameraExempt: boolean;
  };
};

export type PrecheckPayload = {
  camera: boolean;
  microphone: boolean;
  browser: string;
  fullscreen: boolean;
  bandwidthMbps?: number;
  screenWidth?: number;
  screenHeight?: number;
};

export type WaitingCandidate = {
  id: string;
  sessionId: string;
  candidateId: string;
  status: string;
  admittedAt?: string | null;
  precheckPassed: boolean;
  extraTimeMinutes: number;
  extraTimePercent: number;
  breaksAllowed: boolean;
  cameraExempt: boolean;
  candidate: { id: string; name: string; email: string };
};

export type NotificationRow = {
  id: string;
  type: string;
  message: string;
  read: boolean;
  sentAt: string;
  meta?: unknown;
};

export type NotificationPreference = {
  category: string;
  label: string;
  description: string;
  email: boolean;
  inApp: boolean;
};

export type CertificateRow = {
  id: string;
  totalScore: number | null;
  maxScore: number | null;
  certificateUrl: string | null;
  publishedAt: string | null;
  attempt: {
    candidate: { id?: string; name: string; email?: string };
    session: { assessment: { title: string } };
    integrityScore?: number;
  };
};

export type IssuedCertificate = {
  id: string;
  verificationCode: string;
  certificateDownloadUrl?: string;
  candidate: string;
  assessment: string;
  score: number | null;
  maxScore: number | null;
  issuedAt: string | null;
};

export type VerifiedCertificate = {
  valid: boolean;
  candidate: string;
  assessment: string;
  organization: string;
  score: number | null;
  maxScore: number | null;
  integrityScore: number;
  issuedAt: string | null;
  verificationCode: string;
  certificateDownloadUrl?: string;
};

export type OrganizationDetail = {
  id: string;
  name: string;
  slug: string;
  primaryColor: string;
  logoUrl?: string | null;
  customDomain?: string | null;
  licenseTier: string;
  _count?: { users: number; assessments: number; sessions?: number; departments?: number };
};

export type OrgPolicies = {
  id: string;
  name: string;
  slug: string;
  primaryColor: string;
  logoUrl?: string | null;
  customDomain?: string | null;
  licenseTier: string;
  retentionDays: number;
  ipAllowlist: string[];
};

export type WebhookRow = {
  id: string;
  url: string;
  events: string[];
  secret: string;
  active: boolean;
  createdAt: string;
};

export type WebhookDeliveryRow = {
  id: string;
  event: string;
  status: string;
  httpStatus: number | null;
  createdAt: string;
  webhook: { url: string };
};

export type DepartmentRow = {
  id: string;
  name: string;
  _count: { users: number; batches: number };
};

export type AuditLogRow = {
  id: string;
  action: string;
  entity: string;
  entityId?: string | null;
  detail?: string | null;
  createdAt: string;
  actor?: { name: string; email: string } | null;
};
