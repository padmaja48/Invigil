import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Role } from '@prisma/client';
import * as argon2 from 'argon2';

@Injectable()
export class UsersService {
  constructor(private prisma: PrismaService) {}

  findByOrg(orgId: string, role?: Role) {
    return this.prisma.user.findMany({
      where: { organizationId: orgId, ...(role ? { role } : {}) },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        isActive: true,
        createdAt: true,
        departmentId: true,
        batchId: true,
        department: { select: { id: true, name: true } },
        batch: { select: { id: true, name: true, code: true } },
        _count: { select: { enrollments: true, attempts: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async bulkImport(orgId: string, rows: { name: string; email: string; role?: Role }[]) {
    const results = { created: 0, skipped: 0, errors: [] as string[] };
    for (const row of rows) {
      const email = row.email?.toLowerCase().trim();
      if (!email || !email.includes('@')) {
        results.errors.push(`Invalid email: ${row.email}`);
        continue;
      }
      const exists = await this.prisma.user.findFirst({ where: { organizationId: orgId, email } });
      if (exists) { results.skipped++; continue; }
      await this.prisma.user.create({
        data: {
          organizationId: orgId,
          name: row.name || email.split('@')[0],
          email,
          role: row.role || Role.CANDIDATE,
          passwordHash: await argon2.hash('Candidate@123'),
        },
      });
      results.created++;
    }
    return results;
  }

  async setActive(id: string, orgId: string, isActive: boolean) {
    const user = await this.prisma.user.findFirst({ where: { id, organizationId: orgId } });
    if (!user) throw new NotFoundException('User not found');
    return this.prisma.user.update({ where: { id }, data: { isActive }, select: { id: true, isActive: true } });
  }

  async assign(id: string, orgId: string, data: { departmentId?: string | null; batchId?: string | null }) {
    const user = await this.prisma.user.findFirst({ where: { id, organizationId: orgId } });
    if (!user) throw new NotFoundException('User not found');
    if (data.departmentId) {
      const dept = await this.prisma.department.findFirst({ where: { id: data.departmentId, organizationId: orgId } });
      if (!dept) throw new NotFoundException('Department not found');
    }
    if (data.batchId) {
      const batch = await this.prisma.batch.findFirst({ where: { id: data.batchId, organizationId: orgId } });
      if (!batch) throw new NotFoundException('Batch not found');
    }
    return this.prisma.user.update({
      where: { id },
      data: {
        departmentId: data.departmentId === null ? null : data.departmentId ?? undefined,
        batchId: data.batchId === null ? null : data.batchId ?? undefined,
      },
      select: {
        id: true,
        departmentId: true,
        batchId: true,
        department: { select: { name: true } },
        batch: { select: { name: true } },
      },
    });
  }
}
