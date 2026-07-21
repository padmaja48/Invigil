import { Injectable, ForbiddenException, ConflictException, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AttemptStatus, ProctorSeverity, ResultStatus } from '@prisma/client';
import { JudgeService } from '../judge/judge.service';
import { GradingService } from '../grading/grading.service';
import { CertificatesService } from '../certificates/certificates.service';
import { NotificationsService } from '../notifications/notifications.service';
import { WebhooksService } from '../webhooks/webhooks.service';
import { IdentityService } from '../identity/identity.service';
import { AnalyticsService } from '../analytics/analytics.service';
import { RedisCacheService } from '../redis-cache/redis-cache.service';
import { AuditService } from '../common/services/audit.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { createHash } from 'node:crypto';

type AttemptMaps = { examQuestionIds?: string[]; poolQuestionIds?: string[] };
type ExamQuestion = {
  id: string;
  type: string;
  prompt: string;
  options: unknown;
  correctAnswer: unknown;
  points: number;
  sectionId: string | null;
};

@Injectable()
export class AttemptsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AttemptsService.name);
  private autosaveFlushTimer?: NodeJS.Timeout;

  constructor(
    private prisma: PrismaService,
    private judge: JudgeService,
    private grading: GradingService,
    private notifications: NotificationsService,
    private certificates: CertificatesService,
    private webhooks: WebhooksService,
    private identity: IdentityService,
    private analytics: AnalyticsService,
    private redisCache: RedisCacheService,
    private audit: AuditService,
    private realtime: RealtimeGateway,
  ) {}

  onModuleInit() {
    const intervalMs = Number(process.env.AUTOSAVE_FLUSH_MS || 5000);
    this.autosaveFlushTimer = setInterval(() => void this.flushAllAutosaves(), Math.max(intervalMs, 1000));
    this.autosaveFlushTimer.unref?.();
  }

  onModuleDestroy() {
    if (this.autosaveFlushTimer) clearInterval(this.autosaveFlushTimer);
  }

  async mySessions(candidateId: string) {
    const enrollments = await this.prisma.enrollment.findMany({
      where: { candidateId },
      include: {
        session: { include: { assessment: true } },
      },
    });
    const sessionIds = enrollments.map((e) => e.sessionId);
    const attempts = sessionIds.length
      ? await this.prisma.attempt.findMany({
          where: { candidateId, sessionId: { in: sessionIds } },
          include: { result: true },
          orderBy: { startedAt: 'desc' },
        })
      : [];

    return enrollments.map((e) => ({
      ...e,
      attempt: attempts.find((a) => a.sessionId === e.sessionId) ?? null,
    }));
  }

  async myResults(candidateId: string) {
    return this.prisma.attempt.findMany({
      where: { candidateId, status: AttemptStatus.SUBMITTED },
      include: {
        session: { include: { assessment: true } },
        result: true,
      },
      orderBy: { submittedAt: 'desc' },
    });
  }

  async start(sessionId: string, candidateId: string, _precheck?: { identityVerified?: boolean; environmentScanned?: boolean }) {
    const session = await this.prisma.assessmentSession.findUnique({
      where: { id: sessionId },
      include: {
        assessment: {
          include: {
            questions: { orderBy: { orderIndex: 'asc' } },
            pools: { include: { items: { include: { bankItem: true } } } },
          },
        },
      },
    });
    if (!session) throw new ForbiddenException('Session not found');

    const now = new Date();
    if (now < session.startsAt) throw new ConflictException('Exam has not started yet');
    if (now > session.endsAt) throw new ConflictException('Exam window has ended');

    const enrollment = await this.prisma.enrollment.findUnique({
      where: { sessionId_candidateId: { sessionId, candidateId } },
    });
    if (!enrollment) throw new ForbiddenException('Not enrolled');

    let attempt = await this.prisma.attempt.findFirst({
      where: { sessionId, candidateId, status: { in: [AttemptStatus.IN_PROGRESS, AttemptStatus.PAUSED] } },
    });

    if (!attempt) {
      if (session.requirePrecheck && !enrollment.precheckPassed) {
        throw new ConflictException('Complete the system pre-check before starting the exam');
      }
      if (session.waitingRoomEnabled && !enrollment.admittedAt) {
        throw new ConflictException('Waiting for invigilator admission from the waiting room');
      }
    }

    let gate = {
      identityVerified: attempt?.identityVerified ?? false,
      environmentScanned: attempt?.environmentScanned ?? false,
    };
    if (!attempt && session.assessment.practiceMode === false) {
      if (session.assessment.lockdownRules && typeof session.assessment.lockdownRules === 'object') {
        const rules = session.assessment.lockdownRules as { requireIdentity?: boolean; requireEnvironmentScan?: boolean };
        gate = await this.identity.canStart(sessionId, candidateId, rules);
      }
    }

    const submitted = await this.prisma.attempt.count({
      where: { sessionId, candidateId, status: AttemptStatus.SUBMITTED },
    });
    if (!attempt && submitted >= session.assessment.maxAttempts)
      throw new ConflictException('Max attempts reached');

    const durationMins = session.assessment.durationMins;
    const extraMins =
      enrollment.extraTimeMinutes +
      Math.round(durationMins * (enrollment.extraTimePercent / 100));
    const totalMins = durationMins + extraMins;
    const attemptEnd = new Date(Date.now() + totalMins * 60000);
    const endsAt = attemptEnd > session.endsAt ? session.endsAt : attemptEnd;
    const isNew = !attempt;

    if (!attempt) {
      const active = await this.prisma.attempt.count({ where: { sessionId, status: AttemptStatus.IN_PROGRESS } });
      if (active >= session.concurrentLimit) throw new ConflictException('Session at capacity');

      attempt = await this.prisma.attempt.create({
        data: {
          sessionId,
          candidateId,
          status: AttemptStatus.IN_PROGRESS,
          startedAt: new Date(),
          endsAt,
          identityVerified: gate.identityVerified,
          environmentScanned: gate.environmentScanned,
        },
      });
      await this.prisma.assessmentSession.update({ where: { id: sessionId }, data: { status: 'LIVE' } });
      await this.prisma.enrollment.update({
        where: { sessionId_candidateId: { sessionId, candidateId } },
        data: { status: 'started' },
      });
      void this.audit.log(session.organizationId, candidateId, 'attempt.start', 'Attempt', attempt.id, sessionId);
    }

    let maps = (attempt.optionMaps as AttemptMaps | null) ?? {};
    if (isNew && session.assessment.pools.length) {
      const poolQuestionIds = await this.materializePoolQuestions(session.assessment.id, attempt.id, session.assessment.pools);
      const fixedIds = session.assessment.questions.map((q) => q.id);
      maps = { examQuestionIds: [...fixedIds, ...poolQuestionIds], poolQuestionIds };
      await this.prisma.attempt.update({ where: { id: attempt.id }, data: { optionMaps: maps } });
    } else if (!maps.examQuestionIds?.length) {
      maps.examQuestionIds = session.assessment.questions.map((q) => q.id);
    }

    const examIds = new Set(maps.examQuestionIds ?? []);
    const allQuestions = await this.getCachedQuestions(session.assessment.id, [...examIds]);

    const questions = allQuestions.map((q) => ({
      id: q.id,
      type: q.type,
      prompt: q.prompt,
      options: q.options,
      correctAnswer: q.type === 'SQL' ? undefined : q.correctAnswer,
      points: q.points,
      sectionId: q.sectionId,
    }));

    const answerRows = await this.prisma.answer.findMany({ where: { attemptId: attempt.id } });
    const savedAnswers = {
      ...Object.fromEntries(answerRows.map((a) => [a.questionId, a.value])),
      ...(await this.redisCache.getBufferedAttemptAnswers(attempt.id)),
    };

    return {
      attemptId: attempt.id,
      endsAt: attempt.endsAt,
      examTitle: session.assessment.title,
      status: attempt.status,
      invigilatorWarnings: attempt.invigilatorWarnings,
      broadcastWarningUsed: attempt.broadcastWarningUsed,
      questions,
      proctoringLevel: enrollment.cameraExempt ? 'low' : session.assessment.proctoringLevel,
      extraTimeMinutes: extraMins,
      breaksAllowed: enrollment.breaksAllowed,
      savedAnswers,
    };
  }

  async forceSubmitByInvigilator(attemptId: string) {
    const attempt = await this.prisma.attempt.findUnique({ where: { id: attemptId } });
    if (!attempt) throw new ForbiddenException('Attempt not found');
    if (
      attempt.status === AttemptStatus.SUBMITTED ||
      attempt.status === AttemptStatus.TERMINATED ||
      attempt.status === AttemptStatus.DISQUALIFIED
    ) {
      return { submitted: false, alreadyEnded: true as const };
    }
    if (attempt.status === AttemptStatus.PAUSED) {
      await this.prisma.attempt.update({
        where: { id: attemptId },
        data: { status: AttemptStatus.IN_PROGRESS },
      });
    }
    return this.submit(attemptId, attempt.candidateId);
  }

  private async materializePoolQuestions(
    assessmentId: string,
    attemptId: string,
    pools: { id: string; pickCount: number; items: { bankItem: {
      id: string; type: string; prompt: string; options: unknown; correctAnswer: unknown; points: number;
      testCases: unknown; codeTemplate: string | null; sqlSchema: string | null;
    } }[] }[],
  ) {
    const count = await this.prisma.question.count({ where: { assessmentId } });
    const ids: string[] = [];
    let idx = count;

    for (const pool of pools) {
      const shuffled = [...pool.items].sort(() => Math.random() - 0.5);
      const picked = shuffled.slice(0, Math.min(pool.pickCount, shuffled.length));
      for (const item of picked) {
        const b = item.bankItem;
        const options =
          b.type === 'CODING' || b.type === 'SQL'
            ? { testCases: b.testCases, codeTemplate: b.codeTemplate, sqlSchema: b.sqlSchema, ...(b.options as object) }
            : b.options ?? undefined;
        const q = await this.prisma.question.create({
          data: {
            assessmentId,
            bankItemId: b.id,
            type: b.type as never,
            prompt: b.prompt,
            options: options as object,
            correctAnswer: b.correctAnswer ?? undefined,
            points: b.points,
            orderIndex: idx++,
          },
        });
        ids.push(q.id);
      }
    }
    return ids;
  }

  async saveAnswers(attemptId: string, candidateId: string, answers: Record<string, unknown>) {
    const attempt = await this.assertWritable(attemptId, candidateId);
    const buffered = await this.redisCache.bufferAttemptAnswers(attemptId, answers, this.autosaveTtlSeconds());
    if (!buffered) {
      await this.persistAnswers(attemptId, answers);
    }
    return { ok: true, buffered, endsAt: attempt.endsAt };
  }

  async submit(attemptId: string, candidateId: string) {
    const attempt = await this.assertWritable(attemptId, candidateId);
    await this.flushAutosave(attemptId);
    const session = await this.prisma.assessmentSession.findUnique({
      where: { id: attempt.sessionId },
      include: { assessment: { include: { questions: true } } },
    });
    if (!session) throw new ForbiddenException();

    const maps = (attempt.optionMaps as AttemptMaps | null) ?? {};
    const examIds = maps.examQuestionIds?.length
      ? maps.examQuestionIds
      : session.assessment.questions.map((q) => q.id);
    const questions = session.assessment.questions.filter((q) => examIds.includes(q.id));

    const answerRows = await this.prisma.answer.findMany({ where: { attemptId } });
    let autoScore = 0;
    let maxScore = 0;
    let needsManual = false;
    const manualQuestionIds: string[] = [];

    for (const q of questions) {
      maxScore += q.points;
      const ans = answerRows.find((a) => a.questionId === q.id);

      if (q.type === 'MCQ' || q.type === 'TRUE_FALSE' || q.type === 'MULTI_SELECT') {
        const earned = this.autoScoreObjective(q, ans?.value);
        autoScore += earned;
        if (ans) {
          await this.prisma.answer.update({
            where: { attemptId_questionId: { attemptId, questionId: q.id } },
            data: {
              score: earned,
              feedback: earned === q.points ? 'Correct' : earned > 0 ? 'Partially correct' : 'Incorrect',
            },
          });
        }
        continue;
      }

      if (q.type === 'CODING' && ans?.value) {
        const code = typeof ans.value === 'string' ? ans.value : (ans.value as { code?: string }).code || '';
        const language = typeof ans.value === 'string' ? undefined : (ans.value as { language?: string }).language;
        const testCases = this.judge.extractTestCases(q.options);
        if (testCases.length && code) {
          const result = await this.judge.runCoding(code, testCases, false, language);
          const earned = Math.round(q.points * result.score);
          autoScore += earned;
          await this.prisma.answer.update({
            where: { attemptId_questionId: { attemptId, questionId: q.id } },
            data: { score: earned, feedback: `${result.passed}/${result.total} test cases passed` },
          });
          if (result.score < 1) needsManual = true;
          continue;
        }
        needsManual = true;
        continue;
      }

      if (q.type === 'SQL' && ans?.value) {
        const answer = typeof ans.value === 'string' ? ans.value : String((ans.value as { query?: string }).query || '');
        const expected = this.judge.extractSqlExpected(q.correctAnswer);
        if (expected) {
          const result = this.judge.runSql(answer, expected);
          const earned = result.score * q.points;
          autoScore += earned;
          await this.prisma.answer.update({
            where: { attemptId_questionId: { attemptId, questionId: q.id } },
            data: { score: earned, feedback: result.cases[0]?.passed ? 'Query matched expected output' : 'Query did not match' },
          });
          if (!result.cases[0]?.passed) needsManual = true;
          continue;
        }
        needsManual = true;
        continue;
      }

      if (['ESSAY', 'AUDIO', 'VIDEO', 'CASE_STUDY'].includes(q.type)) {
        needsManual = true;
        if (ans) manualQuestionIds.push(q.id);
      }
    }

    const events = await this.prisma.proctorEvent.count({ where: { attemptId, dismissed: false } });
    const integrityScore = Math.max(0, 100 - events * 5);

    await this.prisma.attempt.update({
      where: { id: attemptId },
      data: { status: AttemptStatus.SUBMITTED, submittedAt: new Date(), integrityScore, cheatingScore: 100 - integrityScore },
    });

    const result = await this.prisma.result.create({
      data: {
        attemptId,
        autoScore,
        totalScore: autoScore,
        maxScore,
        status: needsManual ? ResultStatus.PENDING : ResultStatus.PUBLISHED,
        publishedAt: needsManual ? null : new Date(),
      },
    });

    if (manualQuestionIds.length) {
      await this.grading.createTasksForResult(result.id, attemptId, manualQuestionIds);
    } else {
      await this.certificates.autoIssueOnPublish(result.id);
      await this.analytics.recomputeAssessmentRanks(session.assessmentId, session.organizationId);
      void this.webhooks.dispatch(session.organizationId, 'result.published', {
        resultId: result.id,
        attemptId,
        candidateId,
        assessmentId: session.assessmentId,
        totalScore: autoScore,
        maxScore,
      });
    }

    await this.notifications.notify(
      candidateId,
      'exam_submitted',
      `Exam submitted — "${session.assessment.title}". ${needsManual ? 'Results pending manual review.' : `Score: ${autoScore}/${maxScore}`}`,
      { attemptId, sessionId: session.id },
    );

    void this.webhooks.dispatch(session.organizationId, 'exam.submitted', {
      attemptId,
      sessionId: session.id,
      assessmentId: session.assessmentId,
      candidateId,
      score: needsManual ? null : autoScore,
      maxScore,
      needsManual,
    });

    void this.audit.log(session.organizationId, candidateId, 'attempt.submit', 'Attempt', attemptId, session.id);

    this.emitAttemptUpdated(attemptId, session.id, AttemptStatus.SUBMITTED, candidateId);

    return { submitted: true, provisionalScore: needsManual ? null : autoScore, max: maxScore, integrityScore, resultId: result.id };
  }

  private emitAttemptUpdated(attemptId: string, sessionId: string, status: AttemptStatus, candidateId: string) {
    const payload = { attemptId, sessionId, status, candidateId };
    this.realtime.emitToSession(sessionId, 'attempt:updated', payload);
    this.realtime.emitToAttempt(attemptId, 'attempt:updated', payload);
  }

  private async assertWritable(attemptId: string, candidateId: string) {
    const attempt = await this.prisma.attempt.findUnique({ where: { id: attemptId } });
    if (!attempt || attempt.candidateId !== candidateId) throw new ForbiddenException('Not your attempt');
    if (attempt.status === AttemptStatus.SUBMITTED) throw new ConflictException('Already submitted');
    if (attempt.status === AttemptStatus.PAUSED) throw new ConflictException('Exam paused by invigilator');
    if (attempt.status === AttemptStatus.TERMINATED || attempt.status === AttemptStatus.DISQUALIFIED)
      throw new ConflictException('Attempt ended');
    if (attempt.endsAt && new Date() > attempt.endsAt) throw new ConflictException('Time expired');
    return attempt;
  }

  private async getCachedQuestions(assessmentId: string, questionIds: string[]) {
    if (questionIds.length === 0) return [];
    const sortedIds = [...questionIds].sort();
    const fingerprint = createHash('sha1').update(sortedIds.join(',')).digest('hex');
    const cacheKey = `questions:assessment:${assessmentId}:ids:${fingerprint}`;
    const cached = await this.redisCache.getJson<ExamQuestion[]>(cacheKey, 'question');
    if (cached) return cached;

    const allQuestions = await this.prisma.question.findMany({
      where: { id: { in: questionIds }, assessmentId },
      orderBy: { orderIndex: 'asc' },
    });
    const questions = allQuestions.map((q) => ({
      id: q.id,
      type: q.type,
      prompt: q.prompt,
      options: q.options,
      correctAnswer: q.correctAnswer,
      points: q.points,
      sectionId: q.sectionId,
    }));
    await this.redisCache.setJson(cacheKey, questions, this.questionCacheTtlSeconds(), 'question');
    return questions;
  }

  private async flushAllAutosaves() {
    const attemptIds = await this.redisCache.listBufferedAttemptIds();
    for (const attemptId of attemptIds) {
      await this.flushAutosave(attemptId);
    }
  }

  private async flushAutosave(attemptId: string) {
    const rows = await this.redisCache.getBufferedAttemptAnswerRows(attemptId);
    const answers = this.redisCache.decodeAnswerRows(rows);
    const count = Object.keys(answers).length;
    if (!count) return;
    await this.persistAnswers(attemptId, answers);
    const cleared = await this.redisCache.clearBufferedAttemptAnswerRows(attemptId, rows);
    this.logger.log(`autosave flushed ${count} answer(s), cleared ${cleared} buffered field(s): ${attemptId}`);
  }

  private async persistAnswers(attemptId: string, answers: Record<string, unknown>) {
    for (const [questionId, value] of Object.entries(answers)) {
      await this.prisma.answer.upsert({
        where: { attemptId_questionId: { attemptId, questionId } },
        create: { attemptId, questionId, value: value as object },
        update: { value: value as object, savedAt: new Date() },
      });
    }
  }

  private autoScoreObjective(
    question: { type: string; correctAnswer: unknown; points: number },
    value: unknown,
  ) {
    if (value === undefined || value === null) return 0;
    if (question.type === 'MCQ') {
      return Number(value) === Number(question.correctAnswer) ? question.points : 0;
    }
    if (question.type === 'TRUE_FALSE') {
      return Boolean(value) === Boolean(question.correctAnswer) ? question.points : 0;
    }
    if (question.type === 'MULTI_SELECT') {
      const actual = Array.isArray(value) ? value.map(Number).sort((a, b) => a - b) : [];
      const expected = Array.isArray(question.correctAnswer)
        ? question.correctAnswer.map(Number).sort((a, b) => a - b)
        : [];
      if (!expected.length || !actual.length) return 0;
      const correct = actual.filter((item) => expected.includes(item)).length;
      const incorrect = actual.filter((item) => !expected.includes(item)).length;
      if (incorrect > 0) return 0;
      return actual.length === expected.length ? question.points : (question.points * correct) / expected.length;
    }
    return 0;
  }

  private questionCacheTtlSeconds() {
    return Number(process.env.QUESTION_CACHE_TTL_SECONDS || 300);
  }

  private autosaveTtlSeconds() {
    return Number(process.env.AUTOSAVE_TTL_SECONDS || 21600);
  }
}
