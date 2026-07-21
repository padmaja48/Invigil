import { Injectable, ForbiddenException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ProctorSeverity, AttemptStatus } from '@prisma/client';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { WebhooksService } from '../webhooks/webhooks.service';
import { ProctorAnalyzeQueueService } from '../queues/proctor-analyze.processor';
import { AuditService } from '../common/services/audit.service';
import { StorageService } from '../storage/storage.service';
import { AttemptsService } from '../attempts/attempts.service';

const CATALOG: Record<string, { severity: ProctorSeverity; reason: string }> = {
  tab_switch: { severity: ProctorSeverity.MEDIUM, reason: 'Left the exam tab' },
  window_blur: { severity: ProctorSeverity.MEDIUM, reason: 'Exam window lost focus' },
  face_absent: { severity: ProctorSeverity.HIGH, reason: 'No face detected' },
  multi_face: { severity: ProctorSeverity.CRITICAL, reason: 'Multiple faces detected' },
  paste: { severity: ProctorSeverity.HIGH, reason: 'Paste attempt blocked' },
  copy: { severity: ProctorSeverity.MEDIUM, reason: 'Copy attempt blocked' },
  gaze_away: { severity: ProctorSeverity.MEDIUM, reason: 'Gaze diverted from screen' },
  audio_anomaly: { severity: ProctorSeverity.MEDIUM, reason: 'Unexpected audio detected' },
  phone_detected: { severity: ProctorSeverity.CRITICAL, reason: 'Phone-like object detected' },
  vm_detected: { severity: ProctorSeverity.HIGH, reason: 'Virtual machine indicators detected' },
  no_camera: { severity: ProctorSeverity.MEDIUM, reason: 'Camera unavailable' },
  fullscreen_exit: { severity: ProctorSeverity.LOW, reason: 'Left fullscreen mode' },
  devtools_attempt: { severity: ProctorSeverity.HIGH, reason: 'Developer tools shortcut blocked' },
  screen_capture: { severity: ProctorSeverity.HIGH, reason: 'Screen capture attempt blocked' },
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

@Injectable()
export class ProctoringService {
  constructor(
    private prisma: PrismaService,
    private realtime: RealtimeGateway,
    private webhooks: WebhooksService,
    private proctorQueue: ProctorAnalyzeQueueService,
    private audit: AuditService,
    private storage: StorageService,
    private attempts: AttemptsService,
  ) {}

  async logEvent(
    attemptId: string,
    candidateId: string,
    type: string,
    detail?: string,
    aiScore?: number,
    evidence?: string,
    evidenceMeta?: Record<string, unknown>,
    audioEvidence?: string,
  ) {
    const attempt = await this.prisma.attempt.findFirst({
      where: { id: attemptId, candidateId },
      include: { session: { select: { id: true, organizationId: true } } },
    });
    if (!attempt) throw new ForbiddenException('Attempt not found');
    if (attempt.status !== AttemptStatus.IN_PROGRESS && attempt.status !== AttemptStatus.PAUSED) {
      throw new ForbiddenException('Attempt is not active');
    }

    const meta = CATALOG[type] || { severity: 'LOW' as never, reason: type };
    const event = await this.prisma.proctorEvent.create({
      data: {
        attemptId,
        type,
        severity: meta.severity,
        reason: meta.reason,
        detail,
        aiScore,
        evidenceMeta: evidenceMeta as object | undefined,
      },
    });
    this.realtime.emitToSession(attempt.sessionId, 'proctor:event', event);
    this.realtime.emitToAttempt(attemptId, 'proctor:event', event);

    if (evidence || audioEvidence || !aiScore) {
      void this.proctorQueue.analyze({
        eventId: event.id,
        attemptId,
        type,
        evidenceDataUrl: evidence,
        audioDataUrl: audioEvidence,
        evidenceMeta,
      });
    }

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

  async syncEvents(
    attemptId: string,
    candidateId: string,
    incidents: { type: string; detail?: string; evidence?: string; evidenceMeta?: Record<string, unknown>; audioEvidence?: string }[],
  ) {
    const attempt = await this.prisma.attempt.findFirst({ where: { id: attemptId, candidateId } });
    if (!attempt) throw new NotFoundException('Attempt not found');
    const results: Awaited<ReturnType<ProctoringService['logEvent']>>[] = [];
    for (const incident of incidents) {
      results.push(await this.logEvent(
        attemptId,
        candidateId,
        incident.type,
        incident.detail,
        undefined,
        incident.evidence,
        incident.evidenceMeta,
        incident.audioEvidence,
      ));
    }
    return { synced: results.length };
  }

  private emitAction(attemptId: string, sessionId: string, payload: Record<string, unknown>) {
    this.realtime.emitToAttempt(attemptId, 'proctor:action', payload);
    this.realtime.emitToSession(sessionId, 'proctor:action', { attemptId, ...payload });
  }

  private emitAttemptUpdated(attemptId: string, sessionId: string, status: AttemptStatus, candidateId: string) {
    const payload = { attemptId, sessionId, status, candidateId };
    this.realtime.emitToSession(sessionId, 'attempt:updated', payload);
    this.realtime.emitToAttempt(attemptId, 'attempt:updated', payload);
  }

  async intervene(attemptId: string, action: string, by: string, actorId?: string): Promise<InterveneResult> {
    const attempt = await this.prisma.attempt.findUnique({
      where: { id: attemptId },
      include: { session: { select: { id: true, organizationId: true } } },
    });
    if (!attempt) throw new NotFoundException('Attempt not found');

    const normalized = action.toLowerCase().replace(/\s+/g, '_');
    const MAX_WARNINGS = 3;
    let autoSubmitted = false;
    let feedback = '';
    let message = '';
    let warningsUsed = attempt.invigilatorWarnings;
    let warningsRemaining = Math.max(0, MAX_WARNINGS - warningsUsed);
    let attemptStatus = attempt.status;

    if (normalized === 'warn') {
      if (attempt.status === AttemptStatus.SUBMITTED || attempt.status === AttemptStatus.DISQUALIFIED) {
        feedback = 'No action — attempt already ended';
      } else {
        warningsUsed = Math.min(MAX_WARNINGS, attempt.invigilatorWarnings + 1);
        warningsRemaining = Math.max(0, MAX_WARNINGS - warningsUsed);
        message = `Warning ${warningsUsed} of ${MAX_WARNINGS}. ${warningsRemaining} warning${warningsRemaining === 1 ? '' : 's'} remaining.`;
        await this.prisma.attempt.update({
          where: { id: attemptId },
          data: { invigilatorWarnings: warningsUsed, proctorMessage: message },
        });
        feedback = `Warning sent (${warningsUsed}/${MAX_WARNINGS})`;
        if (warningsUsed >= MAX_WARNINGS) {
          await this.attempts.forceSubmitByInvigilator(attemptId);
          autoSubmitted = true;
          attemptStatus = AttemptStatus.SUBMITTED;
          message = 'Exam auto-submitted after 3 invigilator warnings.';
          feedback = '3 warnings reached — exam auto-submitted';
          this.emitAction(attemptId, attempt.session.id, {
            action: 'auto_submit',
            by,
            message,
            reason: 'Your exam was automatically submitted after receiving 3 invigilator warnings.',
            warningsUsed,
            warningsRemaining: 0,
            autoSubmitted: true,
          });
        } else {
          this.emitAction(attemptId, attempt.session.id, {
            action: 'warn',
            by,
            message,
            warningsUsed,
            warningsRemaining,
          });
        }
      }
    } else if (normalized === 'broadcast') {
      if (attempt.broadcastWarningUsed) {
        await this.attempts.forceSubmitByInvigilator(attemptId);
        autoSubmitted = true;
        attemptStatus = AttemptStatus.SUBMITTED;
        message = 'Exam auto-submitted after a second broadcast warning.';
        feedback = 'Broadcast already used — exam auto-submitted';
        this.emitAction(attemptId, attempt.session.id, {
          action: 'auto_submit',
          by,
          message,
          reason: 'Your exam was automatically submitted after a second severe broadcast warning.',
          autoSubmitted: true,
          broadcastAlreadyUsed: true,
        });
      } else {
        await this.prisma.attempt.update({
          where: { id: attemptId },
          data: {
            broadcastWarningUsed: true,
            proctorMessage: 'Severe broadcast warning issued',
          },
        });
        message = 'Severe broadcast warning: follow exam rules immediately. A second broadcast will submit your exam.';
        feedback = 'Severe broadcast warning sent';
        this.emitAction(attemptId, attempt.session.id, {
          action: 'broadcast',
          by,
          message,
          broadcastAlreadyUsed: false,
        });
      }
    } else if (normalized === 'pause') {
      await this.prisma.attempt.update({
        where: { id: attemptId },
        data: { status: AttemptStatus.PAUSED, proctorMessage: 'Exam paused by invigilator' },
      });
      attemptStatus = AttemptStatus.PAUSED;
      message = 'The invigilator paused your exam because you did something suspicious.';
      feedback = 'Exam paused for candidate';
      this.emitAction(attemptId, attempt.session.id, { action: 'pause', by, message });
    } else if (normalized === 'resume') {
      await this.prisma.attempt.update({
        where: { id: attemptId },
        data: { status: AttemptStatus.IN_PROGRESS, proctorMessage: 'Exam resumed by invigilator' },
      });
      attemptStatus = AttemptStatus.IN_PROGRESS;
      message = 'You can continue your exam.';
      feedback = 'Exam resumed for candidate';
      this.emitAction(attemptId, attempt.session.id, { action: 'resume', by, message });
    } else if (normalized === 'disqualify') {
      await this.prisma.attempt.update({
        where: { id: attemptId },
        data: { status: AttemptStatus.DISQUALIFIED, proctorMessage: 'Disqualified by invigilator' },
      });
      attemptStatus = AttemptStatus.DISQUALIFIED;
      message = 'You are disqualified from this exam.';
      feedback = 'Candidate disqualified';
      this.emitAction(attemptId, attempt.session.id, { action: 'disqualify', by, message });
    } else if (normalized === 'terminate') {
      await this.prisma.attempt.update({
        where: { id: attemptId },
        data: { status: AttemptStatus.TERMINATED, proctorMessage: 'Exam terminated by invigilator' },
      });
      attemptStatus = AttemptStatus.TERMINATED;
      message = 'Your exam was terminated by the invigilator.';
      feedback = 'Exam terminated';
      this.emitAction(attemptId, attempt.session.id, { action: 'terminate', by, message });
    } else {
      feedback = `Unknown action: ${normalized}`;
      message = `Invigilator: ${normalized}`;
      this.emitAction(attemptId, attempt.session.id, { action: normalized, by, message });
    }

    if (actorId) {
      void this.audit.log(attempt.session.organizationId, actorId, 'proctor.intervene', 'Attempt', attemptId, normalized);
    }

    if (attemptStatus !== attempt.status) {
      this.emitAttemptUpdated(attemptId, attempt.session.id, attemptStatus, attempt.candidateId);
    }

    return {
      ok: true,
      action: normalized,
      by,
      message,
      feedback,
      attemptStatus,
      warningsUsed: normalized === 'warn' ? warningsUsed : undefined,
      warningsRemaining: normalized === 'warn' ? warningsRemaining : undefined,
      autoSubmitted,
      broadcastAlreadyUsed: normalized === 'broadcast' ? attempt.broadcastWarningUsed : undefined,
    };
  }

  async sessionEvents(sessionId: string) {
    const limit = Number(process.env.PROCTOR_EVENTS_LIMIT || 500);
    const events = await this.prisma.proctorEvent.findMany({
      where: { attempt: { sessionId } },
      orderBy: { createdAt: 'desc' },
      take: limit,
      include: {
        attempt: { select: { id: true, candidate: { select: { id: true, name: true, email: true } } } },
      },
    });
    return Promise.all(
      events.map(async (event) => ({
        ...event,
        evidenceUrl: await this.storage.toDisplayUrl(event.evidenceUrl),
        audioEvidenceUrl: await this.storage.toDisplayUrl(event.audioEvidenceUrl),
      })),
    );
  }

  async getEvent(eventId: string, orgId: string) {
    const event = await this.prisma.proctorEvent.findFirst({
      where: { id: eventId, attempt: { session: { organizationId: orgId } } },
      include: {
        attempt: { select: { id: true, candidate: { select: { name: true, email: true } } } },
      },
    });
    if (!event) return null;
    return {
      ...event,
      evidenceUrl: await this.storage.toDisplayUrl(event.evidenceUrl),
      audioEvidenceUrl: await this.storage.toDisplayUrl(event.audioEvidenceUrl),
    };
  }
}
