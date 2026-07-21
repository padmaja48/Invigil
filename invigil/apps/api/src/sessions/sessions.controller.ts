import { Controller, Get, Post, Body, Param, Patch, UseGuards, Req } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Roles } from '../common/decorators/roles.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { SessionsService } from './sessions.service';

@ApiTags('sessions')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Controller('sessions')
export class SessionsController {
  constructor(private svc: SessionsService) {}

  @Get()
  @Roles(Role.SUPER_ADMIN, Role.TRAINER, Role.INVIGILATOR, Role.OBSERVER)
  list(@Req() req: { user: { organizationId: string } }) {
    return this.svc.list(req.user.organizationId);
  }

  @Get(':id/live')
  @Roles(Role.SUPER_ADMIN, Role.TRAINER, Role.INVIGILATOR, Role.OBSERVER)
  live(@Param('id') id: string) {
    return this.svc.getLive(id);
  }

  @Get(':id')
  @Roles(Role.SUPER_ADMIN, Role.TRAINER, Role.INVIGILATOR, Role.OBSERVER)
  get(@Param('id') id: string) {
    return this.svc.get(id);
  }

  @Post()
  @Roles(Role.SUPER_ADMIN, Role.TRAINER)
  create(@Req() req: { user: { organizationId: string } }, @Body() body: { assessmentId: string; title: string; startsAt: string; endsAt: string; capacity?: number }) {
    return this.svc.create(req.user.organizationId, body);
  }

  @Patch(':id')
  @Roles(Role.SUPER_ADMIN, Role.TRAINER)
  update(
    @Param('id') id: string,
    @Req() req: { user: { organizationId: string } },
    @Body() body: Partial<{ title: string; startsAt: string; endsAt: string; capacity: number; concurrentLimit: number; timezone: string; releaseResults: string; proctorRatio: string }>,
  ) {
    return this.svc.update(id, req.user.organizationId, body);
  }

  @Post(':id/enroll')
  @Roles(Role.SUPER_ADMIN, Role.TRAINER)
  enroll(@Param('id') id: string, @Req() req: { user: { id: string; organizationId: string } }, @Body() body: { candidates: { name: string; email: string }[] }) {
    return this.svc.enroll(id, body.candidates || [], req.user.organizationId, req.user.id);
  }

  @Post(':id/invite')
  @Roles(Role.SUPER_ADMIN, Role.TRAINER)
  invite(
    @Param('id') id: string,
    @Req() req: { user: { id: string; organizationId: string } },
    @Body() body: { candidates: { name?: string; email: string }[]; message?: string },
  ) {
    return this.svc.invite(id, body.candidates || [], req.user.organizationId, body.message, req.user.id);
  }
}
