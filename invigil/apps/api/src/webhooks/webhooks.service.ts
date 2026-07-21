import { Injectable, Logger } from '@nestjs/common';
import { createHmac } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class WebhooksService {
  private readonly log = new Logger(WebhooksService.name);

  constructor(private prisma: PrismaService) {}

  async dispatch(orgId: string, event: string, payload: object) {
    const hooks = await this.prisma.webhook.findMany({
      where: { organizationId: orgId, active: true, events: { has: event } },
    });
    for (const hook of hooks) {
      const delivery = await this.prisma.webhookDelivery.create({
        data: { webhookId: hook.id, event, payload: payload as object, status: 'queued' },
      });
      void this.deliver(hook.url, hook.secret, delivery.id, event, payload);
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

  private async deliver(url: string, secret: string, deliveryId: string, event: string, payload: object) {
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
    } catch (err) {
      this.log.warn(`Webhook delivery failed: ${url} — ${err instanceof Error ? err.message : err}`);
      await this.prisma.webhookDelivery.update({
        where: { id: deliveryId },
        data: { status: 'failed', httpStatus: 0 },
      });
    }
  }
}
