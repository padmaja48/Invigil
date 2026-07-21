import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { WebhookQueueService } from '../queues/webhook.processor';

@Injectable()
export class WebhooksService {
  private readonly log = new Logger(WebhooksService.name);

  constructor(
    private prisma: PrismaService,
    private webhookQueue: WebhookQueueService,
  ) {}

  async dispatch(orgId: string, event: string, payload: object) {
    const hooks = await this.prisma.webhook.findMany({
      where: { organizationId: orgId, active: true, events: { has: event } },
    });
    for (const hook of hooks) {
      const delivery = await this.prisma.webhookDelivery.create({
        data: { webhookId: hook.id, event, payload: payload as object, status: 'queued' },
      });
      await this.webhookQueue.enqueue({
        deliveryId: delivery.id,
        url: hook.url,
        secret: hook.secret,
        event,
        payload,
      });
    }
  }

  listDeliveries(orgId: string) {
    return this.prisma.webhookDelivery.findMany({
      where: { webhook: { organizationId: orgId } },
      include: { webhook: { select: { url: true } } },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }
}
