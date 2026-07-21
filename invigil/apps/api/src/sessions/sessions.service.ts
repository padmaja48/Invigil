import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { AttemptStatus, SessionStatus } from '@prisma/client';
import { AuditService } from '../common/services/audit.service';
import { InviteQueueService } from '../queues/invite.processor';
import { InviteJobService } from '../queues/invite-job.service';
import { PrismaService } from '../prisma/prisma.service';

type CandidateInput = { name?: string; email: string };
type SessionUpdateInput = Partial<{
  title: string;
  startsAt: string;
  endsAt: string;
  capacity: number;
  concurrentLimit: number;
  timezone: string;
  releaseResults: string;
  proctorRatio: string;
}>;

@Injectable()
export class SessionsService {
  constructor(
    private prisma: PrismaService,
    private inviteJobs: InviteJobService,
    private inviteQueue: InviteQueueService,
    private audit: AuditService,
  ) {}

  list(orgId: string) {
    return this.prisma.assessmentSession.findMany({
      where: { organizationId: orgId },
      include: { assessment: { select: { title: true } }, _count: { select: { enrollments: true } } },
      orderBy: { startsAt: 'desc' },
    });
  }

  get(id: string) {
    return this.prisma.assessmentSession.findUnique({
      where: { id },
      include: {
        assessment: true,
        enrollments: { include: { candidate: { select: { id: true, name: true, email: true } } } },
      },
    });
  }

  getLive(id: string) {
    return this.prisma.assessmentSession.findUnique({
      where: { id },
      include: {
        assessment: { select: { title: true, durationMins: true } },
        attempts: {
          include: {
            candidate: { select: { id: true, name: true, email: true } },
            events: { where: { dismissed: false }, orderBy: { createdAt: 'desc' }, take: 3 },
            result: { select: { totalScore: true, maxScore: true, status: true } },
          },
          orderBy: { startedAt: 'desc' },
        },
      },
    });
  }

  create(orgId: string, data: { assessmentId: string; title: string; startsAt: string; endsAt: string; capacity?: number; concurrentLimit?: number }) {
    const startsAt = new Date(data.startsAt);
    const endsAt = new Date(data.endsAt);
    if (!data.title?.trim()) throw new BadRequestException('Session title is required');
    if (!Number.isFinite(startsAt.getTime()) || !Number.isFinite(endsAt.getTime()) || startsAt >= endsAt) {
      throw new BadRequestException('Session start/end time is invalid');
    }
    const capacity = data.capacity || 1000;
    return this.prisma.assessmentSession.create({
      data: {
        organizationId: orgId,
        assessmentId: data.assessmentId,
        title: data.title.trim(),
        startsAt,
        endsAt,
        capacity,
        concurrentLimit: data.concurrentLimit ?? capacity,
      },
    });
  }

  async update(sessionId: string, orgId: string, data: SessionUpdateInput) {
    const session = await this.prisma.assessmentSession.findFirst({
      where: { id: sessionId, organizationId: orgId },
      include: {
        _count: { select: { enrollments: true } },
        attempts: {
          where: { status: { in: [AttemptStatus.IN_PROGRESS, AttemptStatus.PAUSED] } },
          select: { id: true, endsAt: true },
        },
      },
    });
    if (!session) throw new NotFoundException('Session not found');

    const activeCount = session.attempts.length;
    const nextStartsAt = data.startsAt ? new Date(data.startsAt) : session.startsAt;
    const nextEndsAt = data.endsAt ? new Date(data.endsAt) : session.endsAt;
    const nextCapacity = data.capacity ?? session.capacity;
    const nextConcurrentLimit = data.concurrentLimit ?? session.concurrentLimit;

    if (data.title !== undefined && !data.title.trim()) throw new BadRequestException('Session title is required');
    if (!Number.isFinite(nextStartsAt.getTime()) || !Number.isFinite(nextEndsAt.getTime()) || nextStartsAt >= nextEndsAt) {
      throw new BadRequestException('Session start/end time is invalid');
    }
    if (nextCapacity < session._count.enrollments) {
      throw new ConflictException('Capacity cannot be lower than current enrollments');
    }
    if (nextConcurrentLimit < activeCount) {
      throw new ConflictException('Concurrent limit cannot be lower than active attempts');
    }
    if (activeCount > 0) {
      if (data.startsAt && nextStartsAt.getTime() !== session.startsAt.getTime()) {
        throw new ConflictException('Cannot change start time while attempts are in progress');
      }
      if (nextEndsAt <= new Date()) {
        throw new ConflictException('Cannot set end time in the past while attempts are in progress');
      }
      const latestAttemptEnd = session.attempts.reduce<Date | null>((latest, attempt) => {
        if (!attempt.endsAt) return latest;
        return !latest || attempt.endsAt > latest ? attempt.endsAt : latest;
      }, null);
      if (latestAttemptEnd && nextEndsAt < latestAttemptEnd) {
        throw new ConflictException('Session end time cannot be before an active attempt end time');
      }
    }

    return this.prisma.assessmentSession.update({
      where: { id: sessionId },
      data: {
        ...(data.title !== undefined ? { title: data.title.trim() } : {}),
        ...(data.startsAt !== undefined ? { startsAt: nextStartsAt } : {}),
        ...(data.endsAt !== undefined ? { endsAt: nextEndsAt } : {}),
        ...(data.capacity !== undefined ? { capacity: nextCapacity } : {}),
        ...(data.concurrentLimit !== undefined ? { concurrentLimit: nextConcurrentLimit } : {}),
        ...(data.timezone !== undefined ? { timezone: data.timezone || 'UTC' } : {}),
        ...(data.releaseResults !== undefined ? { releaseResults: data.releaseResults } : {}),
        ...(data.proctorRatio !== undefined ? { proctorRatio: data.proctorRatio } : {}),
      },
      include: { assessment: { select: { title: true } }, _count: { select: { enrollments: true } } },
    });
  }

  async enroll(sessionId: string, candidates: CandidateInput[], orgId: string, actorId?: string) {
    const session = await this.prisma.assessmentSession.findFirst({ where: { id: sessionId, organizationId: orgId } });
    if (!session) throw new NotFoundException('Session not found');
    const results = { enrolled: 0, created: 0, skipped: 0, errors: [] as string[] };
    for (const candidate of candidates) {
      try {
        const email = candidate.email.toLowerCase().trim();
        const { user, created } = await this.inviteJobs.findOrCreateCandidatePublic(orgId, { ...candidate, email });
        if (created) results.created++;
        const enrolled = await this.inviteJobs.enrollCandidatePublic(session.id, session.capacity, user.id);
        if (enrolled) results.enrolled++;
        else results.skipped++;
      } catch (e) {
        results.errors.push(`${candidate.email}: ${e instanceof Error ? e.message : 'Enroll failed'}`);
      }
    }
    if (actorId) {
      void this.audit.log(orgId, actorId, 'session.enroll', 'AssessmentSession', sessionId, `enrolled=${results.enrolled}`);
    }
    return results;
  }

  async invite(sessionId: string, candidates: CandidateInput[], orgId: string, message?: string, actorId?: string) {
    const session = await this.prisma.assessmentSession.findFirst({
      where: { id: sessionId, organizationId: orgId },
    });
    if (!session) throw new NotFoundException('Session not found');
    if (!Array.isArray(candidates) || candidates.length === 0) throw new BadRequestException('At least one candidate is required');
    if (candidates.length > 500) throw new BadRequestException('Invite batch cannot exceed 500 candidates');

    const payload = { sessionId, orgId, candidates, message };
    const asyncThreshold = Number(process.env.INVITE_ASYNC_THRESHOLD || 15);

    if (process.env.INVITE_ASYNC !== 'false' && candidates.length > asyncThreshold) {
      const job = await this.inviteQueue.enqueue(payload);
      if (actorId) {
        void this.audit.log(orgId, actorId, 'session.invite.queued', 'AssessmentSession', sessionId, `count=${candidates.length}`);
      }
      return {
        queued: true,
        jobId: job.id,
        count: candidates.length,
        invited: 0,
        enrolled: 0,
        created: 0,
        skipped: 0,
        errors: [] as string[],
      };
    }

    const result = await this.inviteJobs.processBatch(payload);
    if (actorId) {
      void this.audit.log(orgId, actorId, 'session.invite', 'AssessmentSession', sessionId, `invited=${result.invited}`);
    }
    return { queued: false, ...result };
  }

  setLive(id: string) {
    return this.prisma.assessmentSession.update({ where: { id }, data: { status: SessionStatus.LIVE } });
  }
}
