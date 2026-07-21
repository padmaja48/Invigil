import { Controller, Get, Post, Patch, Body, Param, UseGuards, Req } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Roles } from '../common/decorators/roles.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { WaitingRoomService, PrecheckPayload } from './waiting-room.service';

@ApiTags('waiting-room')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Controller()
export class WaitingRoomController {
  constructor(private svc: WaitingRoomService) {}

  @Get('candidate/sessions/:sessionId/precheck')
  @Roles(Role.CANDIDATE)
  precheckStatus(@Param('sessionId') sessionId: string, @Req() req: { user: { id: string } }) {
    return this.svc.getPrecheckStatus(sessionId, req.user.id);
  }

  @Post('candidate/sessions/:sessionId/precheck')
  @Roles(Role.CANDIDATE)
  submitPrecheck(
    @Param('sessionId') sessionId: string,
    @Req() req: { user: { id: string } },
    @Body() body: PrecheckPayload,
  ) {
    return this.svc.submitPrecheck(sessionId, req.user.id, body);
  }

  @Post('candidate/sessions/:sessionId/waiting-room/join')
  @Roles(Role.CANDIDATE)
  joinWaiting(@Param('sessionId') sessionId: string, @Req() req: { user: { id: string } }) {
    return this.svc.joinWaitingRoom(sessionId, req.user.id);
  }

  @Get('sessions/:sessionId/waiting-room')
  @Roles(Role.SUPER_ADMIN, Role.TRAINER, Role.INVIGILATOR, Role.OBSERVER)
  waitingList(@Param('sessionId') sessionId: string, @Req() req: { user: { organizationId: string } }) {
    return this.svc.getWaitingRoom(sessionId, req.user.organizationId);
  }

  @Post('sessions/:sessionId/admit')
  @Roles(Role.SUPER_ADMIN, Role.TRAINER, Role.INVIGILATOR)
  admit(
    @Param('sessionId') sessionId: string,
    @Req() req: { user: { id: string; organizationId: string } },
    @Body() body: { candidateIds?: string[]; admitAll?: boolean },
  ) {
    return this.svc.admit(sessionId, req.user.organizationId, req.user.id, body);
  }

  @Patch('sessions/:sessionId/enrollments/:enrollmentId/accommodations')
  @Roles(Role.SUPER_ADMIN, Role.TRAINER, Role.INVIGILATOR)
  accommodations(
    @Param('sessionId') sessionId: string,
    @Param('enrollmentId') enrollmentId: string,
    @Req() req: { user: { organizationId: string } },
    @Body() body: { extraTimeMinutes?: number; extraTimePercent?: number; breaksAllowed?: boolean; cameraExempt?: boolean },
  ) {
    return this.svc.updateAccommodations(sessionId, enrollmentId, req.user.organizationId, body);
  }
}
