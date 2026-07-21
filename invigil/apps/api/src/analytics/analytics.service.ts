import { Injectable, NotFoundException } from '@nestjs/common';
import { AttemptStatus, ResultStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class AnalyticsService {
  constructor(private prisma: PrismaService) {}

  async sessionStats(sessionId: string) {
    const attempts = await this.prisma.attempt.findMany({ where: { sessionId } });
    const events = await this.prisma.proctorEvent.count({ where: { attempt: { sessionId }, dismissed: false } });
    return {
      inProgress: attempts.filter((a) => a.status === 'IN_PROGRESS').length,
      submitted: attempts.filter((a) => a.status === 'SUBMITTED').length,
      paused: attempts.filter((a) => a.status === 'PAUSED').length,
      flagged: events,
      total: attempts.length,
    };
  }

  async orgOverview(orgId: string) {
    const [assessments, sessions, candidates, results, events] = await Promise.all([
      this.prisma.assessment.count({ where: { organizationId: orgId } }),
      this.prisma.assessmentSession.count({ where: { organizationId: orgId } }),
      this.prisma.user.count({ where: { organizationId: orgId, role: 'CANDIDATE' } }),
      this.prisma.result.findMany({
        where: { attempt: { session: { organizationId: orgId } } },
        include: { attempt: { include: { candidate: { select: { name: true } }, session: { include: { assessment: { select: { title: true } } } } } } },
        orderBy: { attempt: { submittedAt: 'desc' } },
        take: 50,
      }),
      this.prisma.proctorEvent.count({ where: { attempt: { session: { organizationId: orgId } }, dismissed: false } }),
    ]);

    const scores = results.filter((r) => r.totalScore != null && r.maxScore).map((r) => (r.totalScore! / r.maxScore!) * 100);
    const avgScore = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : 0;
    const passRate = scores.length ? Math.round((scores.filter((s) => s >= 60).length / scores.length) * 100) : 0;

    const scoreBuckets = [0, 0, 0, 0, 0];
    for (const s of scores) {
      const idx = Math.min(4, Math.floor(s / 20));
      scoreBuckets[idx]++;
    }

    const eventTypes = await this.prisma.proctorEvent.groupBy({
      by: ['type'],
      where: { attempt: { session: { organizationId: orgId } } },
      _count: true,
      orderBy: { _count: { type: 'desc' } },
      take: 8,
    });

    return {
      assessments,
      sessions,
      candidates,
      integrityAlerts: events,
      avgScore,
      passRate,
      completionRate: sessions ? Math.min(100, Math.round((results.length / Math.max(candidates, 1)) * 100)) : 0,
      scoreDistribution: scoreBuckets.map((count, i) => ({ range: `${i * 20}-${i * 20 + 19}%`, count })),
      proctorBreakdown: eventTypes.map((e) => ({ type: e.type, count: e._count })),
      recentSubmissions: results.slice(0, 10).map((r) => ({
        id: r.id,
        candidate: r.attempt.candidate.name,
        assessment: r.attempt.session.assessment.title,
        score: r.totalScore,
        maxScore: r.maxScore,
        integrity: r.attempt.integrityScore,
        submittedAt: r.attempt.submittedAt,
        status: r.status,
      })),
    };
  }

  async exportReport(orgId: string) {
    const results = await this.prisma.result.findMany({
      where: { attempt: { session: { organizationId: orgId } } },
      include: {
        attempt: {
          include: {
            candidate: { select: { name: true, email: true } },
            session: { include: { assessment: { select: { title: true } } } },
          },
        },
      },
      orderBy: { attempt: { submittedAt: 'desc' } },
    });

    return results.map((r) => ({
      candidate: r.attempt.candidate.name,
      email: r.attempt.candidate.email,
      assessment: r.attempt.session.assessment.title,
      session: r.attempt.session.title,
      score: r.totalScore,
      maxScore: r.maxScore,
      integrity: r.attempt.integrityScore,
      status: r.status,
      submittedAt: r.attempt.submittedAt,
    }));
  }

  async assessmentItemAnalysis(assessmentId: string, orgId: string) {
    const assessment = await this.prisma.assessment.findFirst({
      where: { id: assessmentId, organizationId: orgId },
      include: { questions: { orderBy: { orderIndex: 'asc' } } },
    });
    if (!assessment) throw new NotFoundException('Assessment not found');

    const results = await this.prisma.result.findMany({
      where: {
        attempt: { session: { assessmentId, organizationId: orgId }, status: AttemptStatus.SUBMITTED },
      },
      include: {
        attempt: {
          include: { answers: true },
        },
      },
    });
    const scoredResults = results.filter((result) => result.totalScore != null && result.maxScore);
    const scorePercent = (result: (typeof results)[number]) => result.maxScore ? (result.totalScore ?? 0) / result.maxScore : 0;
    const sorted = [...scoredResults].sort((left, right) => scorePercent(right) - scorePercent(left));
    const groupSize = sorted.length >= 4 ? Math.max(1, Math.ceil(sorted.length * 0.27)) : Math.max(1, Math.floor(sorted.length / 2));
    const top = sorted.slice(0, groupSize);
    const bottom = sorted.slice(-groupSize);

    return {
      assessmentId,
      title: assessment.title,
      submittedAttempts: results.length,
      items: assessment.questions.map((question, index) => {
        const answers = results
          .map((result) => result.attempt.answers.find((answer) => answer.questionId === question.id))
          .filter(Boolean);
        const ratios = answers.map((answer) => this.itemScoreRatio(question, answer!));
        const correct = ratios.filter((ratio) => ratio > 0.999).length;
        const difficulty = ratios.length ? this.round((ratios.reduce((sum, ratio) => sum + ratio, 0) / ratios.length) * 100, 1) : null;
        const percentCorrect = ratios.length ? this.round((correct / ratios.length) * 100, 1) : null;
        const discrimination = sorted.length >= 2
          ? this.round(this.averageGroupRatio(top, question.id, question) - this.averageGroupRatio(bottom, question.id, question), 3)
          : null;

        return {
          questionId: question.id,
          orderIndex: index + 1,
          type: question.type,
          prompt: question.prompt,
          points: question.points,
          attempts: results.length,
          answered: answers.length,
          correct,
          percentCorrect,
          difficultyIndex: difficulty,
          discriminationIndex: discrimination,
          averageTimeSpentSeconds: null,
        };
      }),
    };
  }

  async recomputeAssessmentRanks(assessmentId: string, orgId?: string) {
    const assessment = await this.prisma.assessment.findFirst({
      where: { id: assessmentId, ...(orgId ? { organizationId: orgId } : {}) },
      select: { id: true },
    });
    if (!assessment) throw new NotFoundException('Assessment not found');

    const results = await this.prisma.result.findMany({
      where: {
        status: ResultStatus.PUBLISHED,
        totalScore: { not: null },
        maxScore: { not: null },
        attempt: { session: { assessmentId, ...(orgId ? { organizationId: orgId } : {}) } },
      },
      select: { id: true, totalScore: true, maxScore: true },
    });
    const scored = results
      .map((result) => ({
        ...result,
        scorePercent: result.maxScore ? (result.totalScore ?? 0) / result.maxScore : 0,
      }))
      .sort((left, right) => right.scorePercent - left.scorePercent);

    let lastScore: number | null = null;
    let lastRank = 0;
    for (const [index, result] of scored.entries()) {
      const rank = lastScore === result.scorePercent ? lastRank : index + 1;
      const below = scored.filter((row) => row.scorePercent < result.scorePercent).length;
      const percentile = scored.length <= 1 ? 100 : this.round((below / (scored.length - 1)) * 100, 1);
      await this.prisma.result.update({
        where: { id: result.id },
        data: { rank, percentile },
      });
      lastScore = result.scorePercent;
      lastRank = rank;
    }

    return { assessmentId, updated: scored.length };
  }

  private itemScoreRatio(question: { correctAnswer: unknown; points: number; type: string }, answer: { value: unknown; score: number | null }) {
    if (answer.score != null) return question.points ? Math.max(0, Math.min(1, answer.score / question.points)) : 0;
    if (answer.value === undefined || answer.value === null) return 0;
    if (question.type === 'MCQ') return Number(answer.value) === Number(question.correctAnswer) ? 1 : 0;
    if (question.type === 'TRUE_FALSE') return Boolean(answer.value) === Boolean(question.correctAnswer) ? 1 : 0;
    return JSON.stringify(answer.value) === JSON.stringify(question.correctAnswer) ? 1 : 0;
  }

  private averageGroupRatio(
    group: { attempt: { answers: { questionId: string; value: unknown; score: number | null }[] } }[],
    questionId: string,
    question: { correctAnswer: unknown; points: number; type: string },
  ) {
    if (!group.length) return 0;
    const ratios = group.map((result) => {
      const answer = result.attempt.answers.find((row) => row.questionId === questionId);
      return answer ? this.itemScoreRatio(question, answer) : 0;
    });
    return ratios.reduce((sum, ratio) => sum + ratio, 0) / ratios.length;
  }

  private round(value: number, digits = 0) {
    const factor = 10 ** digits;
    return Math.round(value * factor) / factor;
  }
}
