import { Body, Controller, Get, Param, Patch, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Roles } from '../common/decorators/roles.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { GradingService } from './grading.service';

@ApiTags('grading')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Controller('grading')
export class GradingController {
  constructor(private svc: GradingService) {}

  @Get('queue')
  @Roles(Role.EVALUATOR, Role.SUPER_ADMIN, Role.TRAINER)
  queue(@Req() req: { user: { organizationId: string } }) {
    return this.svc.queue(req.user.organizationId);
  }

  @Get('tasks/:id')
  @Roles(Role.EVALUATOR, Role.SUPER_ADMIN, Role.TRAINER)
  getTask(@Param('id') id: string, @Req() req: { user: { organizationId: string } }) {
    return this.svc.getTask(id, req.user.organizationId);
  }

  @Patch('tasks/:id')
  @Roles(Role.EVALUATOR, Role.SUPER_ADMIN, Role.TRAINER)
  grade(
    @Param('id') id: string,
    @Req() req: { user: { id: string; organizationId: string } },
    @Body() body: { score: number; feedback?: string },
  ) {
    return this.svc.grade(id, req.user.id, req.user.organizationId, body.score, body.feedback);
  }
}
