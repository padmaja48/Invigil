import { Controller, Get, Post, Patch, Body, Param, UseGuards, Req } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Roles } from '../common/decorators/roles.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { AttemptsService } from './attempts.service';

@ApiTags('attempts')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Controller()
export class AttemptsController {
  constructor(private svc: AttemptsService) {}

  @Get('candidate/sessions')
  @Roles(Role.CANDIDATE)
  mySessions(@Req() req: { user: { id: string } }) {
    return this.svc.mySessions(req.user.id);
  }

  @Get('candidate/results')
  @Roles(Role.CANDIDATE)
  myResults(@Req() req: { user: { id: string } }) {
    return this.svc.myResults(req.user.id);
  }

  @Post('attempts/sessions/:sessionId/start')
  @Roles(Role.CANDIDATE)
  start(@Param('sessionId') sessionId: string, @Req() req: { user: { id: string } }, @Body() body: { precheck?: object }) {
    return this.svc.start(sessionId, req.user.id, body.precheck as { identityVerified?: boolean; environmentScanned?: boolean });
  }

  @Patch('attempts/:id/answers')
  @Roles(Role.CANDIDATE)
  save(@Param('id') id: string, @Req() req: { user: { id: string } }, @Body() body: { answers: Record<string, unknown> }) {
    return this.svc.saveAnswers(id, req.user.id, body.answers || {});
  }

  @Post('attempts/:id/submit')
  @Roles(Role.CANDIDATE)
  submit(@Param('id') id: string, @Req() req: { user: { id: string } }) {
    return this.svc.submit(id, req.user.id);
  }
}
