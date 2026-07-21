import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class BatchesService {
  constructor(private prisma: PrismaService) {}

  list(orgId: string) {
    return this.prisma.batch.findMany({
      where: { organizationId: orgId },
      include: {
        department: { select: { id: true, name: true } },
        _count: { select: { users: true } },
      },
      orderBy: { name: 'asc' },
    });
  }

  create(orgId: string, data: { name: string; code?: string; departmentId?: string }) {
    return this.prisma.batch.create({
      data: {
        organizationId: orgId,
        name: data.name,
        code: data.code,
        departmentId: data.departmentId,
      },
      include: { department: { select: { id: true, name: true } }, _count: { select: { users: true } } },
    });
  }

  async remove(id: string, orgId: string) {
    const batch = await this.prisma.batch.findFirst({ where: { id, organizationId: orgId } });
    if (!batch) throw new NotFoundException('Batch not found');
    await this.prisma.user.updateMany({ where: { batchId: id }, data: { batchId: null } });
    await this.prisma.batch.delete({ where: { id } });
    return { deleted: true };
  }
}
