import { Injectable, Logger } from '@nestjs/common';
import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Job, Queue } from 'bullmq';
import { Prisma } from '@prisma/client';
import { ProctorSeverity } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { PROCTOR_ANALYZE_QUEUE } from './queue.constants';

export type ProctorAnalyzeJob = {
  eventId: string;
  attemptId: string;
  type: string;
  evidenceDataUrl?: string;
  audioDataUrl?: string;
  evidenceMeta?: Record<string, unknown>;
};

const SEVERITY_SCORES: Record<string, number> = {
  tab_switch: 0.55,
  window_blur: 0.5,
  face_absent: 0.85,
  multi_face: 0.95,
  gaze_away: 0.65,
  audio_anomaly: 0.6,
  phone_detected: 0.92,
  paste: 0.75,
  copy: 0.5,
  vm_detected: 0.7,
  no_camera: 0.4,
  fullscreen_exit: 0.45,
  devtools_attempt: 0.8,
  screen_capture: 0.85,
  shortcut_blocked: 0.4,
};

@Injectable()
export class ProctorAnalyzeQueueService {
  constructor(@InjectQueue(PROCTOR_ANALYZE_QUEUE) private queue: Queue<ProctorAnalyzeJob>) {}

  analyze(payload: ProctorAnalyzeJob) {
    return this.queue.add('analyze', payload, { removeOnComplete: 200, attempts: 2 });
  }
}

@Processor(PROCTOR_ANALYZE_QUEUE)
export class ProctorAnalyzeProcessor extends WorkerHost {
  private readonly logger = new Logger(ProctorAnalyzeProcessor.name);

  constructor(
    private prisma: PrismaService,
    private storage: StorageService,
    private realtime: RealtimeGateway,
  ) {
    super();
  }

  async process(job: Job<ProctorAnalyzeJob>) {
    const { eventId, attemptId, type, evidenceDataUrl, audioDataUrl, evidenceMeta } = job.data;
    let evidenceUrl: string | undefined;
    let audioEvidenceUrl: string | undefined;
    let aiScore = SEVERITY_SCORES[type] ?? 0.45;

    if (evidenceDataUrl) {
      try {
        const { buffer, mime, ext } = this.storage.decodeDataUrl(evidenceDataUrl);
        const key = `proctor/${attemptId}/${eventId}${ext}`;
        const stored = await this.storage.upload(key, buffer, mime);
        evidenceUrl = stored.key;
        if (['face_absent', 'multi_face', 'gaze_away', 'phone_detected'].includes(type) && buffer.length > 4096) {
          aiScore = Math.min(0.99, aiScore + 0.05);
        }
      } catch (e) {
        this.logger.warn(`Evidence upload failed for ${eventId}: ${e instanceof Error ? e.message : e}`);
      }
    }

    if (audioDataUrl) {
      try {
        const { buffer, mime, ext } = this.storage.decodeDataUrl(audioDataUrl);
        const key = `proctor/${attemptId}/${eventId}-audio${ext}`;
        const stored = await this.storage.upload(key, buffer, mime);
        audioEvidenceUrl = stored.key;
        if (type === 'audio_anomaly') {
          aiScore = Math.min(0.99, aiScore + Math.min(0.15, buffer.length / 50000));
        }
      } catch (e) {
        this.logger.warn(`Audio evidence upload failed for ${eventId}: ${e instanceof Error ? e.message : e}`);
      }
    }

    const metaBoxes = (evidenceMeta?.boxes as { confidence?: number }[] | undefined) || [];
    const topConfidence = metaBoxes.reduce((max, box) => Math.max(max, box.confidence ?? 0), 0);
    if (topConfidence > 0) {
      aiScore = Math.max(aiScore, Math.min(0.99, topConfidence));
    }

    const severity =
      aiScore >= 0.9 ? ProctorSeverity.CRITICAL
      : aiScore >= 0.75 ? ProctorSeverity.HIGH
      : aiScore >= 0.55 ? ProctorSeverity.MEDIUM
      : ProctorSeverity.LOW;

    const updated = await this.prisma.proctorEvent.update({
      where: { id: eventId },
      data: {
        aiScore,
        evidenceUrl,
        audioEvidenceUrl,
        severity,
        evidenceMeta: evidenceMeta as Prisma.InputJsonValue | undefined,
      },
      include: { attempt: { select: { sessionId: true } } },
    });

    const displayUrl = await this.storage.toDisplayUrl(evidenceUrl);
    const audioDisplayUrl = await this.storage.toDisplayUrl(audioEvidenceUrl);

    this.realtime.emitToSession(updated.attempt.sessionId, 'proctor:analyzed', {
      eventId,
      attemptId,
      aiScore,
      evidenceUrl: displayUrl,
      audioEvidenceUrl: audioDisplayUrl,
      severity,
      evidenceMeta,
    });

    return { eventId, aiScore, evidenceUrl, audioEvidenceUrl };
  }
}
