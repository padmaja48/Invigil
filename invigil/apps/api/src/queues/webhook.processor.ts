import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { createHmac } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { WEBHOOK_QUEUE } from './queue.constants';

export type WebhookJobPayload = {
  deliveryId: string;
  url: string;
  secret: string;
  event: string;
  payload: object;
};

@Injectable()
export class WebhookQueueService {
  constructor(@InjectQueue(WEBHOOK_QUEUE) private queue: Queue<WebhookJobPayload>) {}

  enqueue(data: WebhookJobPayload) {
    return this.queue.add('deliver', data, {
      attempts: 5,
      backoff: { type: 'exponential', delay: 5000 },
      removeOnComplete: 500,
    });
  }
}

@Processor(WEBHOOK_QUEUE)
export class WebhookProcessor extends WorkerHost {
  private readonly log = new Logger(WebhookProcessor.name);

  constructor(private prisma: PrismaService) {
    super();
  }

  async process(job: Job<WebhookJobPayload>) {
    const { deliveryId, url, secret, event, payload } = job.data;
    const body = JSON.stringify({ event, data: payload, at: new Date().toISOString() });
    const signature = createHmac('sha256', secret).update(body).digest('hex');
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Invigil-Signature': signature,
          'X-Invigil-Event': event,
        },
        body,
        signal: AbortSignal.timeout(8000),
      });
      await this.prisma.webhookDelivery.update({
        where: { id: deliveryId },
        data: { status: res.ok ? 'delivered' : 'failed', httpStatus: res.status },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return { delivered: true };
    } catch (err) {
      this.log.warn(`Webhook attempt ${job.attemptsMade + 1} failed: ${url}`);
      throw err;
    }
  }
}
