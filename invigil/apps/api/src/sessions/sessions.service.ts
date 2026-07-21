import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { AttemptStatus, SessionStatus } from '@prisma/client';
import { EMAIL_SERVICE, EmailService } from '../auth/email.service';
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
    @Inject(EMAIL_SERVICE) private email: EmailService,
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

  create(orgId: string, data: { assessmentId: string; title: string; startsAt: string; endsAt: string; capacity?: number }) {
    const startsAt = new Date(data.startsAt);
    const endsAt = new Date(data.endsAt);
    if (!data.title?.trim()) throw new BadRequestException('Session title is required');
    if (!Number.isFinite(startsAt.getTime()) || !Number.isFinite(endsAt.getTime()) || startsAt >= endsAt) {
      throw new BadRequestException('Session start/end time is invalid');
    }
    return this.prisma.assessmentSession.create({
      data: {
        organizationId: orgId,
        assessmentId: data.assessmentId,
        title: data.title.trim(),
        startsAt,
        endsAt,
        capacity: data.capacity || 1000,
        concurrentLimit: data.capacity || 1000,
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

  async enroll(sessionId: string, candidates: CandidateInput[], orgId: string) {
    const session = await this.prisma.assessmentSession.findFirst({ where: { id: sessionId, organizationId: orgId } });
    if (!session) throw new NotFoundException('Session not found');
    const results = { enrolled: 0, created: 0 };
    for (const candidate of candidates) {
      const { user, created } = await this.findOrCreateCandidate(orgId, candidate);
      if (created) results.created++;
      if (await this.enrollCandidate(sessionId, user.id)) results.enrolled++;
    }
    return results;
  }

  async invite(sessionId: string, candidates: CandidateInput[], orgId: string, message?: string) {
    const session = await this.prisma.assessmentSession.findFirst({
      where: { id: sessionId, organizationId: orgId },
      include: { assessment: { select: { title: true } }, organization: { select: { name: true } } },
    });
    if (!session) throw new NotFoundException('Session not found');
    if (!Array.isArray(candidates) || candidates.length === 0) throw new BadRequestException('At least one candidate is required');
    if (candidates.length > 200) throw new BadRequestException('Invite batch cannot exceed 200 candidates');

    const results = { invited: 0, enrolled: 0, created: 0, skipped: 0, errors: [] as string[] };
    const seen = new Set<string>();
    for (const candidate of candidates) {
      const email = this.normalizeEmail(candidate.email);
      if (seen.has(email)) {
        results.skipped++;
        continue;
      }
      seen.add(email);
      try {
        const { user, created } = await this.findOrCreateCandidate(orgId, { ...candidate, email });
        const enrolled = await this.enrollCandidate(sessionId, user.id);
        if (created) results.created++;
        if (enrolled) results.enrolled++;
        await this.email.send(this.inviteEmail(session, user.email, user.name, message));
        results.invited++;
        await this.pause(100);
      } catch (e) {
        results.errors.push(`${email}: ${e instanceof Error ? e.message : 'Invite failed'}`);
      }
    }
    return results;
  }

  setLive(id: string) {
    return this.prisma.assessmentSession.update({ where: { id }, data: { status: SessionStatus.LIVE } });
  }

  private normalizeEmail(email?: string) {
    const normalized = String(email || '').toLowerCase().trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) throw new BadRequestException('Invalid candidate email');
    return normalized;
  }

  private async findOrCreateCandidate(orgId: string, candidate: CandidateInput) {
    const email = this.normalizeEmail(candidate.email);
    let user = await this.prisma.user.findFirst({ where: { organizationId: orgId, email } });
    let created = false;
    if (!user) {
      const argon2 = await import('argon2');
      user = await this.prisma.user.create({
        data: {
          organizationId: orgId,
          name: candidate.name?.trim() || email.split('@')[0],
          email,
          role: 'CANDIDATE',
          passwordHash: await argon2.hash('Candidate@123'),
        },
      });
      created = true;
    }
    return { user, created };
  }

  private async enrollCandidate(sessionId: string, candidateId: string) {
    const dup = await this.prisma.enrollment.findUnique({
      where: { sessionId_candidateId: { sessionId, candidateId } },
    });
    if (dup) return false;
    await this.prisma.enrollment.create({ data: { sessionId, candidateId } });
    return true;
  }

  private inviteEmail(
    session: { title: string; startsAt: Date; assessment: { title: string }; organization: { name: string } },
    to: string,
    name: string,
    message?: string,
  ) {
    const appUrl = (process.env.APP_URL || process.env.CORS_ORIGIN?.split(',')[0] || 'http://localhost:3000').trim();
    const loginUrl = `${appUrl.replace(/\/$/, '')}/login`;
    const startsAt = session.startsAt.toISOString();
    const text = [
      `Hi ${name},`,
      '',
      `You are invited to "${session.assessment.title}" in session "${session.title}" by ${session.organization.name}.`,
      `Starts: ${startsAt}`,
      `Sign in: ${loginUrl}`,
      message ? `Message: ${message}` : '',
      '',
      'If this is your first invite, use the default temporary password: Candidate@123',
    ].filter(Boolean).join('\n');

    return {
      to,
      subject: `Invitation: ${session.assessment.title}`,
      text,
      html: [
        `<p>Hi ${this.escapeHtml(name)},</p>`,
        `<p>You are invited to <strong>${this.escapeHtml(session.assessment.title)}</strong>.</p>`,
        `<p><strong>Session:</strong> ${this.escapeHtml(session.title)}<br/><strong>Starts:</strong> ${startsAt}</p>`,
        message ? `<p>${this.escapeHtml(message)}</p>` : '',
        `<p><a href="${this.escapeHtml(loginUrl)}">Sign in to Invigil</a></p>`,
        '<p>If this is your first invite, use the default temporary password: <strong>Candidate@123</strong></p>',
      ].filter(Boolean).join(''),
    };
  }

  private pause(ms: number) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private escapeHtml(value: string) {
    return value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }
}
