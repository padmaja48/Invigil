import { Controller, Get, Param, Post, UseGuards, Req } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Roles } from '../common/decorators/roles.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { AnalyticsService } from './analytics.service';

@ApiTags('analytics')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Controller('analytics')
export class AnalyticsController {
  constructor(private svc: AnalyticsService) {}

  @Get('overview')
  @Roles(Role.SUPER_ADMIN, Role.TRAINER, Role.INVIGILATOR)
  overview(@Req() req: { user: { organizationId: string } }) {
    return this.svc.orgOverview(req.user.organizationId);
  }

  @Get('reports/export')
  @Roles(Role.SUPER_ADMIN, Role.TRAINER, Role.EVALUATOR)
  export(@Req() req: { user: { organizationId: string } }) {
    return this.svc.exportReport(req.user.organizationId);
  }

  @Get('session/:id')
  @Roles(Role.SUPER_ADMIN, Role.TRAINER, Role.INVIGILATOR)
  session(@Param('id') id: string) {
    return this.svc.sessionStats(id);
  }

  @Get('assessment/:id/items')
  @Roles(Role.SUPER_ADMIN, Role.TRAINER, Role.INVIGILATOR)
  assessmentItems(@Param('id') id: string, @Req() req: { user: { organizationId: string } }) {
    return this.svc.assessmentItemAnalysis(id, req.user.organizationId);
  }

  @Post('assessment/:id/recompute-ranks')
  @Roles(Role.SUPER_ADMIN, Role.TRAINER)
  recomputeRanks(@Param('id') id: string, @Req() req: { user: { organizationId: string } }) {
    return this.svc.recomputeAssessmentRanks(id, req.user.organizationId);
  }
}
