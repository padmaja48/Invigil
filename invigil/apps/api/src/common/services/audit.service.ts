import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class AuditService {
  constructor(private prisma: PrismaService) {}

  log(orgId: string, actorId: string | null, action: string, entity: string, entityId?: string, detail?: string) {
    return this.prisma.auditLog.create({
      data: { organizationId: orgId, actorId, action, entity, entityId, detail },
    });
  }
}
