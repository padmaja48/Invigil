import { Body, Controller, Get, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Roles } from '../common/decorators/roles.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';

@ApiTags('organizations')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Controller('organizations')
export class OrganizationsController {
  constructor(private prisma: PrismaService, private settings: SettingsService) {}

  @Get()
  @Roles(Role.SUPER_ADMIN)
  list() {
    return this.prisma.organization.findMany({
      include: { _count: { select: { users: true, assessments: true, sessions: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  @Post()
  @Roles(Role.SUPER_ADMIN)
  async create(@Req() req: { user: { id: string } }, @Body() body: { name: string; slug: string; primaryColor?: string }) {
    const org = await this.prisma.organization.create({
      data: {
        name: body.name,
        slug: body.slug.toLowerCase().replace(/\s+/g, '-'),
        primaryColor: body.primaryColor || '#0E9F8E',
      },
    });
    await this.settings.log(org.id, req.user.id, 'create', 'organization', org.id, body.name);
    return org;
  }

  @Get('current')
  @Roles(Role.SUPER_ADMIN, Role.TRAINER, Role.INVIGILATOR, Role.EVALUATOR, Role.CANDIDATE, Role.OBSERVER)
  current(@Req() req: { user: { organizationId: string } }) {
    return this.prisma.organization.findUnique({
      where: { id: req.user.organizationId },
      include: { _count: { select: { users: true, assessments: true, departments: true } } },
    });
  }

  @Get(':id')
  @Roles(Role.SUPER_ADMIN)
  get(@Param('id') id: string) {
    return this.prisma.organization.findUnique({
      where: { id },
      include: { _count: { select: { users: true, assessments: true, sessions: true } } },
    });
  }

  @Patch('current/branding')
  @Roles(Role.SUPER_ADMIN)
  branding(
    @Req() req: { user: { id: string; organizationId: string } },
    @Body() body: { primaryColor?: string; logoUrl?: string; name?: string },
  ) {
    return this.prisma.organization.update({ where: { id: req.user.organizationId }, data: body }).then(async (org) => {
      await this.settings.log(req.user.organizationId, req.user.id, 'update', 'organization', org.id, 'branding');
      return org;
    });
  }
}
