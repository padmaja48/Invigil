import { Inject, Injectable } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { EmailMessage, EmailService, EMAIL_SERVICE } from '../auth/email.service';
import { EMAIL_QUEUE } from './queue.constants';
import { SmtpEmailService } from './email.processor';

import { StubEmailService } from '../auth/email.service';

@Injectable()
export class EmailQueueService implements EmailService {
  private readonly direct = new SmtpEmailService();

  constructor(@InjectQueue(EMAIL_QUEUE) private queue: Queue<EmailMessage>) {}

  async send(message: EmailMessage): Promise<void> {
    const useQueue = process.env.EMAIL_USE_QUEUE !== 'false';
    if (useQueue) {
      await this.queue.add('send', message, { removeOnComplete: 500, attempts: 3, backoff: { type: 'exponential', delay: 2000 } });
      return;
    }
    await this.direct.send(message);
  }
}

/** Factory for auth module — queues emails when Redis is available */
export function emailServiceFactory(emailQueue: EmailQueueService): EmailService {
  const provider = (process.env.EMAIL_PROVIDER || 'smtp').toLowerCase();
  if (provider === 'stub') return new StubEmailService();
  return emailQueue;
}

export const EMAIL_SERVICE_FACTORY = {
  provide: EMAIL_SERVICE,
  useFactory: emailServiceFactory,
  inject: [EmailQueueService],
};
