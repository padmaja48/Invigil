import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { AuditService } from '../common/services/audit.service';

export type PrecheckPayload = {
  camera: boolean;
  microphone: boolean;
  browser: string;
  fullscreen: boolean;
  bandwidthMbps?: number;
  screenWidth?: number;
  screenHeight?: number;
};

@Injectable()
export class WaitingRoomService {
  constructor(
    private prisma: PrismaService,
    private realtime: RealtimeGateway,
    private audit: AuditService,
  ) {}

  async joinWaitingRoom(sessionId: string, candidateId: string) {
    const enrollment = await this.getEnrollment(sessionId, candidateId);
    const session = enrollment.session;
    if (!session.waitingRoomEnabled) {
      if (!enrollment.admittedAt) {
        await this.prisma.enrollment.update({
          where: { id: enrollment.id },
          data: { admittedAt: new Date(), status: 'admitted' },
        });
      }
      return { status: 'admitted', waitingRoomEnabled: false };
    }
    if (session.requirePrecheck && !enrollment.precheckPassed) {
      throw new ConflictException('Complete the system pre-check before joining the waiting room');
    }
    await this.prisma.enrollment.update({
      where: { id: enrollment.id },
      data: { status: 'waiting' },
    });
    this.realtime.emitToSession(sessionId, 'waiting:joined', {
      candidateId,
      name: enrollment.candidate.name,
      email: enrollment.candidate.email,
    });
    return {
      status: enrollment.admittedAt ? 'admitted' : 'waiting',
      waitingRoomEnabled: true,
      admittedAt: enrollment.admittedAt,
      sessionTitle: session.title,
      startsAt: session.startsAt,
    };
  }

  getWaitingRoom(sessionId: string, orgId: string) {
    return this.prisma.enrollment.findMany({
      where: {
        sessionId,
        session: { organizationId: orgId },
        OR: [{ status: 'waiting' }, { admittedAt: null, status: { not: 'started' } }],
      },
      include: { candidate: { select: { id: true, name: true, email: true } } },
      orderBy: { invitedAt: 'asc' },
    });
  }

  async admit(sessionId: string, orgId: string, actorId: string, opts: { candidateIds?: string[]; admitAll?: boolean }) {
    const session = await this.prisma.assessmentSession.findFirst({ where: { id: sessionId, organizationId: orgId } });
    if (!session) throw new NotFoundException('Session not found');

    const waiting = await this.prisma.enrollment.findMany({
      where: {
        sessionId,
        admittedAt: null,
        ...(opts.admitAll ? {} : { candidateId: { in: opts.candidateIds || [] } }),
      },
      include: { candidate: { select: { id: true, name: true } } },
    });
    if (!waiting.length) return { admitted: 0 };

    const now = new Date();
    await this.prisma.enrollment.updateMany({
      where: { id: { in: waiting.map((w) => w.id) } },
      data: { admittedAt: now, status: 'admitted' },
    });

    for (const row of waiting) {
      this.realtime.emitToUser(row.candidateId, 'waiting:admitted', { sessionId, sessionTitle: session.title });
    }
    this.realtime.emitToSession(sessionId, 'waiting:updated', { admitted: waiting.length });
    void this.audit.log(orgId, actorId, 'session.admit', 'AssessmentSession', sessionId, `count=${waiting.length}`);
    return { admitted: waiting.length, candidates: waiting.map((w) => w.candidate) };
  }

  async submitPrecheck(sessionId: string, candidateId: string, details: PrecheckPayload) {
    const enrollment = await this.getEnrollment(sessionId, candidateId);
    const passed = details.camera && details.microphone && details.browser.length > 0;
    await this.prisma.enrollment.update({
      where: { id: enrollment.id },
      data: {
        precheckPassed: passed,
        precheckAt: new Date(),
        precheckDetails: details as object,
      },
    });
    return { passed, details };
  }

  getPrecheckStatus(sessionId: string, candidateId: string) {
    return this.getEnrollment(sessionId, candidateId).then((e) => ({
      passed: e.precheckPassed,
      precheckAt: e.precheckAt,
      details: e.precheckDetails,
      requirePrecheck: e.session.requirePrecheck,
      waitingRoomEnabled: e.session.waitingRoomEnabled,
      admittedAt: e.admittedAt,
      sessionTitle: e.session.title,
      startsAt: e.session.startsAt,
      accommodations: {
        extraTimeMinutes: e.extraTimeMinutes,
        extraTimePercent: e.extraTimePercent,
        breaksAllowed: e.breaksAllowed,
        cameraExempt: e.cameraExempt,
      },
    }));
  }

  async updateAccommodations(
    sessionId: string,
    enrollmentId: string,
    orgId: string,
    data: Partial<{
      extraTimeMinutes: number;
      extraTimePercent: number;
      breaksAllowed: boolean;
      cameraExempt: boolean;
    }>,
  ) {
    const enrollment = await this.prisma.enrollment.findFirst({
      where: { id: enrollmentId, sessionId, session: { organizationId: orgId } },
    });
    if (!enrollment) throw new NotFoundException('Enrollment not found');
    return this.prisma.enrollment.update({
      where: { id: enrollmentId },
      data: {
        ...(data.extraTimeMinutes !== undefined ? { extraTimeMinutes: Math.max(0, data.extraTimeMinutes) } : {}),
        ...(data.extraTimePercent !== undefined ? { extraTimePercent: Math.max(0, Math.min(100, data.extraTimePercent)) } : {}),
        ...(data.breaksAllowed !== undefined ? { breaksAllowed: data.breaksAllowed } : {}),
        ...(data.cameraExempt !== undefined ? { cameraExempt: data.cameraExempt } : {}),
      },
    });
  }

  private async getEnrollment(sessionId: string, candidateId: string) {
    const enrollment = await this.prisma.enrollment.findUnique({
      where: { sessionId_candidateId: { sessionId, candidateId } },
      include: {
        candidate: { select: { id: true, name: true, email: true } },
        session: { select: { id: true, title: true, startsAt: true, endsAt: true, waitingRoomEnabled: true, requirePrecheck: true, organizationId: true } },
      },
    });
    if (!enrollment) throw new ForbiddenException('Not enrolled in this session');
    return enrollment;
  }
}
