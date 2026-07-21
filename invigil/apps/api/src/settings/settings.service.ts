import { Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class SettingsService {
  constructor(private prisma: PrismaService) {}

  getPolicies(orgId: string) {
    return this.prisma.organization.findUnique({
      where: { id: orgId },
      select: {
        id: true,
        name: true,
        slug: true,
        primaryColor: true,
        logoUrl: true,
        customDomain: true,
        licenseTier: true,
        retentionDays: true,
        ipAllowlist: true,
      },
    });
  }

  updatePolicies(orgId: string, data: { retentionDays?: number; ipAllowlist?: string[]; primaryColor?: string; logoUrl?: string; customDomain?: string }) {
    return this.prisma.organization.update({ where: { id: orgId }, data });
  }

  listWebhooks(orgId: string) {
    return this.prisma.webhook.findMany({ where: { organizationId: orgId }, orderBy: { createdAt: 'desc' } });
  }

  createWebhook(orgId: string, data: { url: string; events: string[] }) {
    return this.prisma.webhook.create({
      data: {
        organizationId: orgId,
        url: data.url,
        events: data.events,
        secret: randomBytes(16).toString('hex'),
        active: true,
      },
    });
  }

  async deleteWebhook(id: string, orgId: string) {
    const wh = await this.prisma.webhook.findFirst({ where: { id, organizationId: orgId } });
    if (!wh) throw new NotFoundException('Webhook not found');
    await this.prisma.webhook.delete({ where: { id } });
    return { deleted: true };
  }

  listDepartments(orgId: string) {
    return this.prisma.department.findMany({
      where: { organizationId: orgId },
      include: { _count: { select: { users: true, batches: true } } },
    });
  }

  createDepartment(orgId: string, name: string) {
    return this.prisma.department.create({ data: { organizationId: orgId, name } });
  }

  auditLogs(orgId: string) {
    return this.prisma.auditLog.findMany({
      where: { organizationId: orgId },
      include: { actor: { select: { name: true, email: true } } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async log(orgId: string, actorId: string | null, action: string, entity: string, entityId?: string, detail?: string) {
    return this.prisma.auditLog.create({
      data: { organizationId: orgId, actorId, action, entity, entityId, detail },
    });
  }
}
