import { Controller, Get, Post, Body, Param, UseGuards, Req } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Roles } from '../common/decorators/roles.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { ProctoringService } from './proctoring.service';

@ApiTags('proctoring')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Controller('proctoring')
export class ProctoringController {
  constructor(private svc: ProctoringService) {}

  @Post('events')
  @Roles(Role.CANDIDATE)
  logEvent(
    @Body() body: {
      attemptId: string;
      type: string;
      detail?: string;
      aiScore?: number;
      evidence?: string;
      evidenceMeta?: Record<string, unknown>;
      audioEvidence?: string;
    },
    @Req() req: { user: { id: string } },
  ) {
    return this.svc.logEvent(
      body.attemptId,
      req.user.id,
      body.type,
      body.detail,
      body.aiScore,
      body.evidence,
      body.evidenceMeta,
      body.audioEvidence,
    );
  }

  @Post('attempts/:id/sync')
  @Roles(Role.CANDIDATE)
  sync(
    @Param('id') id: string,
    @Req() req: { user: { id: string } },
    @Body() body: { incidents: { type: string; detail?: string; evidence?: string; evidenceMeta?: Record<string, unknown>; audioEvidence?: string }[] },
  ) {
    return this.svc.syncEvents(id, req.user.id, body.incidents || []);
  }

  @Get('sessions/:id/events')
  @Roles(Role.SUPER_ADMIN, Role.INVIGILATOR, Role.OBSERVER, Role.TRAINER)
  sessionEvents(@Param('id') id: string) {
    return this.svc.sessionEvents(id);
  }

  @Get('events/:eventId')
  @Roles(Role.SUPER_ADMIN, Role.INVIGILATOR, Role.OBSERVER, Role.TRAINER)
  getEvent(@Param('eventId') eventId: string, @Req() req: { user: { organizationId: string } }) {
    return this.svc.getEvent(eventId, req.user.organizationId);
  }

  @Post('attempts/:id/intervene')
  @Roles(Role.INVIGILATOR, Role.SUPER_ADMIN)
  intervene(@Param('id') id: string, @Req() req: { user: { id: string; name: string } }, @Body() body: { action: string }) {
    return this.svc.intervene(id, body.action || 'warn', req.user.name, req.user.id);
  }
}
