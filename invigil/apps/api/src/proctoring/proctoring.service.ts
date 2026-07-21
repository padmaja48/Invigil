import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ProctorSeverity, AttemptStatus } from '@prisma/client';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { WebhooksService } from '../webhooks/webhooks.service';

const CATALOG: Record<string, { severity: ProctorSeverity; reason: string }> = {
  tab_switch: { severity: ProctorSeverity.MEDIUM, reason: 'Left the exam tab' },
  face_absent: { severity: ProctorSeverity.HIGH, reason: 'No face detected' },
  multi_face: { severity: ProctorSeverity.CRITICAL, reason: 'Multiple faces detected' },
  paste: { severity: ProctorSeverity.HIGH, reason: 'Paste attempt blocked' },
  gaze_away: { severity: ProctorSeverity.MEDIUM, reason: 'Gaze diverted from screen' },
  audio_anomaly: { severity: ProctorSeverity.MEDIUM, reason: 'Unexpected audio detected' },
  phone_detected: { severity: ProctorSeverity.CRITICAL, reason: 'Phone-like object detected' },
};

@Injectable()
export class ProctoringService {
  constructor(private prisma: PrismaService, private realtime: RealtimeGateway, private webhooks: WebhooksService) {}

  async logEvent(attemptId: string, type: string, detail?: string, aiScore?: number) {
    const attempt = await this.prisma.attempt.findUnique({
      where: { id: attemptId },
      include: { session: { select: { id: true, organizationId: true } } },
    });
    if (!attempt) throw new Error('Attempt not found');
    const meta = CATALOG[type] || { severity: ProctorSeverity.LOW, reason: type };
    const event = await this.prisma.proctorEvent.create({
      data: {
        attemptId,
        type,
        severity: meta.severity,
        reason: meta.reason,
        detail,
        aiScore,
      },
    });
    this.realtime.emitToSession(attempt.sessionId, 'proctor:event', event);
    this.realtime.emitToAttempt(attemptId, 'proctor:event', event);
    if (meta.severity === ProctorSeverity.HIGH || meta.severity === ProctorSeverity.CRITICAL) {
      void this.webhooks.dispatch(attempt.session.organizationId, 'proctor.alert', {
        attemptId,
        sessionId: attempt.sessionId,
        type,
        severity: meta.severity,
        reason: meta.reason,
        detail,
      });
    }
    return event;
  }

  async intervene(attemptId: string, action: string, by: string) {
    const attempt = await this.prisma.attempt.findUnique({ where: { id: attemptId } });
    if (!attempt) throw new Error('Attempt not found');
    const statusMap: Record<string, AttemptStatus> = {
      pause: AttemptStatus.PAUSED,
      terminate: AttemptStatus.TERMINATED,
      disqualify: AttemptStatus.DISQUALIFIED,
    };
    if (statusMap[action]) {
      await this.prisma.attempt.update({
        where: { id: attemptId },
        data: { status: statusMap[action], proctorMessage: `Invigilator action: ${action}` },
      });
    } else if (action === 'resume') {
      await this.prisma.attempt.update({
        where: { id: attemptId },
        data: { status: AttemptStatus.IN_PROGRESS, proctorMessage: 'Exam resumed by invigilator' },
      });
    } else if (action === 'warn') {
      await this.prisma.attempt.update({
        where: { id: attemptId },
        data: { proctorMessage: 'Warning issued by invigilator' },
      });
    }
    const payload = { action, by, message: `Invigilator: ${action}` };
    this.realtime.emitToAttempt(attemptId, 'proctor:action', payload);
    this.realtime.emitToSession(attempt.sessionId, 'proctor:action', { attemptId, ...payload });
    return payload;
  }

  sessionEvents(sessionId: string) {
    return this.prisma.proctorEvent.findMany({
      where: { attempt: { sessionId } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }
}
