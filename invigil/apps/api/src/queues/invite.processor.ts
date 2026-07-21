import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { INVITE_QUEUE } from './queue.constants';
import { InviteJobService } from './invite-job.service';

export type InviteJobPayload = {
  sessionId: string;
  orgId: string;
  candidates: { name?: string; email: string }[];
  message?: string;
};

@Injectable()
export class InviteQueueService {
  constructor(@InjectQueue(INVITE_QUEUE) private queue: Queue<InviteJobPayload>) {}

  enqueue(payload: InviteJobPayload) {
    return this.queue.add('batch', payload, {
      attempts: 3,
      backoff: { type: 'exponential', delay: 3000 },
      removeOnComplete: 200,
    });
  }
}

@Processor(INVITE_QUEUE)
export class InviteProcessor extends WorkerHost {
  private readonly log = new Logger(InviteProcessor.name);

  constructor(private inviteJobs: InviteJobService) {
    super();
  }

  async process(job: Job<InviteJobPayload>) {
    const result = await this.inviteJobs.processBatch(job.data);
    this.log.log(`Invite batch ${job.id}: invited=${result.invited} errors=${result.errors.length}`);
    return result;
  }
}
