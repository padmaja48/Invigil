import { Injectable, NotFoundException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ResultStatus, Role } from '@prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { CertificatesService } from '../certificates/certificates.service';
import { WebhooksService } from '../webhooks/webhooks.service';
import { AnalyticsService } from '../analytics/analytics.service';

@Injectable()
export class GradingService {
  constructor(
    private prisma: PrismaService,
    private notifications: NotificationsService,
    private certificates: CertificatesService,
    private webhooks: WebhooksService,
    private analytics: AnalyticsService,
  ) {}

  async queue(orgId: string) {
    return this.prisma.gradingTask.findMany({
      where: {
        status: 'pending',
        result: { attempt: { session: { organizationId: orgId } } },
      },
      include: {
        question: { select: { id: true, type: true, prompt: true, points: true } },
        result: {
          include: {
            attempt: {
              include: {
                candidate: { select: { id: true, name: true, email: true } },
                session: { include: { assessment: { select: { title: true } } } },
              },
            },
          },
        },
      },
      orderBy: { result: { attempt: { submittedAt: 'asc' } } },
    });
  }

  async getTask(taskId: string, orgId: string) {
    const task = await this.prisma.gradingTask.findFirst({
      where: {
        id: taskId,
        result: { attempt: { session: { organizationId: orgId } } },
      },
      include: {
        question: true,
        result: {
          include: {
            attempt: {
              include: {
                candidate: { select: { name: true, email: true } },
                session: { include: { assessment: { select: { title: true } } } },
                answers: true,
              },
            },
          },
        },
      },
    });
    if (!task) throw new NotFoundException('Grading task not found');
    const answer = task.result.attempt.answers.find((a) => a.questionId === task.questionId);
    return { ...task, answer };
  }

  async grade(taskId: string, graderId: string, orgId: string, score: number, feedback?: string) {
    const task = await this.getTask(taskId, orgId);
    if (score < 0 || score > task.question.points) {
      throw new ForbiddenException(`Score must be between 0 and ${task.question.points}`);
    }

    await this.prisma.gradingTask.update({
      where: { id: taskId },
      data: { graderId, score, feedback, status: 'graded', gradedAt: new Date() },
    });

    await this.prisma.answer.updateMany({
      where: { attemptId: task.result.attemptId, questionId: task.questionId },
      data: { score, feedback, gradedAt: new Date() },
    });

    return this.recalculateResult(task.resultId);
  }

  async createTasksForResult(resultId: string, attemptId: string, questionIds: string[]) {
    if (!questionIds.length) return;
    await this.prisma.gradingTask.createMany({
      data: questionIds.map((questionId) => ({ resultId, questionId, status: 'pending' })),
      skipDuplicates: true,
    });

    const attempt = await this.prisma.attempt.findUnique({
      where: { id: attemptId },
      include: {
        candidate: { select: { name: true } },
        session: { select: { organizationId: true, assessment: { select: { title: true } } } },
      },
    });
    if (!attempt) return;

    const evaluators = await this.prisma.user.findMany({
      where: { organizationId: attempt.session.organizationId, role: Role.EVALUATOR, isActive: true },
      select: { id: true },
    });
    const label = questionIds.length === 1 ? 'question' : 'questions';
    for (const ev of evaluators) {
      await this.notifications.notify(
        ev.id,
        'grading_task',
        `New grading task: ${attempt.candidate.name} — ${attempt.session.assessment.title} (${questionIds.length} ${label})`,
        { resultId, attemptId },
      );
    }
  }

  private async recalculateResult(resultId: string) {
    const result = await this.prisma.result.findUnique({
      where: { id: resultId },
      include: {
        gradingTasks: true,
        attempt: {
          include: {
            answers: true,
            candidate: true,
            session: { select: { organizationId: true, assessmentId: true, assessment: true } },
          },
        },
      },
    });
    if (!result) throw new NotFoundException();

    const manualScore = result.gradingTasks
      .filter((t) => t.status === 'graded' && t.score != null)
      .reduce((sum, t) => sum + t.score!, 0);

    const autoFromAnswers = result.attempt.answers
      .filter((a) => a.score != null && !result.gradingTasks.some((t) => t.questionId === a.questionId))
      .reduce((sum, a) => sum + (a.score ?? 0), 0);

    const totalScore = autoFromAnswers + manualScore;
    const allGraded = result.gradingTasks.every((t) => t.status === 'graded');
    const status = allGraded ? ResultStatus.PUBLISHED : ResultStatus.PENDING;

    const updated = await this.prisma.result.update({
      where: { id: resultId },
      data: {
        manualScore,
        totalScore,
        status,
        publishedAt: allGraded ? new Date() : null,
      },
    });

    if (allGraded) {
      await this.certificates.autoIssueOnPublish(resultId);
      await this.analytics.recomputeAssessmentRanks(result.attempt.session.assessmentId, result.attempt.session.organizationId);
      await this.notifications.notify(
        result.attempt.candidateId,
        'result_published',
        `Your results for "${result.attempt.session.assessment.title}" are ready — Score: ${totalScore}/${result.maxScore}`,
        { resultId, assessment: result.attempt.session.assessment.title },
      );
      void this.webhooks.dispatch(result.attempt.session.organizationId, 'result.published', {
        resultId,
        attemptId: result.attemptId,
        candidateId: result.attempt.candidateId,
        assessmentId: result.attempt.session.assessmentId,
        totalScore,
        maxScore: result.maxScore,
      });
    }

    return updated;
  }
}
