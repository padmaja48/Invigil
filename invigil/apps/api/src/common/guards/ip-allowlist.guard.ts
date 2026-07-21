import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { PrismaService } from '../../prisma/prisma.service';
import { ipMatchesAllowlist } from '../utils/ip-match';

@Injectable()
export class IpAllowlistGuard implements CanActivate {
  constructor(
    private reflector: Reflector,
    private prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest<{ user?: { organizationId?: string }; ip?: string; headers?: Record<string, string> }>();
    const orgId = req.user?.organizationId;
    if (!orgId) return true;

    const org = await this.prisma.organization.findUnique({
      where: { id: orgId },
      select: { ipAllowlist: true },
    });
    const allowlist = org?.ipAllowlist?.filter(Boolean) ?? [];
    if (!allowlist.length) return true;

    const clientIp =
      req.headers?.['x-forwarded-for']?.split(',')[0]?.trim() ||
      req.headers?.['x-real-ip'] ||
      req.ip ||
      '';
    if (!ipMatchesAllowlist(String(clientIp), allowlist)) {
      throw new ForbiddenException('Access denied from this network location');
    }
    return true;
  }
}
