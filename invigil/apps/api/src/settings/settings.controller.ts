import { Body, Controller, Delete, Get, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Roles } from '../common/decorators/roles.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { SettingsService } from './settings.service';
import { WebhooksService } from '../webhooks/webhooks.service';

@ApiTags('settings')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Controller('settings')
export class SettingsController {
  constructor(private svc: SettingsService, private webhookSvc: WebhooksService) {}

  @Get('policies')
  @Roles(Role.SUPER_ADMIN, Role.TRAINER)
  policies(@Req() req: { user: { organizationId: string } }) {
    return this.svc.getPolicies(req.user.organizationId);
  }

  @Patch('policies')
  @Roles(Role.SUPER_ADMIN)
  updatePolicies(
    @Req() req: { user: { id: string; organizationId: string } },
    @Body() body: { retentionDays?: number; ipAllowlist?: string[]; primaryColor?: string; logoUrl?: string; customDomain?: string },
  ) {
    return this.svc.updatePolicies(req.user.organizationId, body);
  }

  @Get('webhooks')
  @Roles(Role.SUPER_ADMIN)
  webhooks(@Req() req: { user: { organizationId: string } }) {
    return this.svc.listWebhooks(req.user.organizationId);
  }

  @Post('webhooks')
  @Roles(Role.SUPER_ADMIN)
  createWebhook(@Req() req: { user: { organizationId: string } }, @Body() body: { url: string; events: string[] }) {
    return this.svc.createWebhook(req.user.organizationId, body);
  }

  @Delete('webhooks/:id')
  @Roles(Role.SUPER_ADMIN)
  deleteWebhook(@Param('id') id: string, @Req() req: { user: { organizationId: string } }) {
    return this.svc.deleteWebhook(id, req.user.organizationId);
  }

  @Get('departments')
  @Roles(Role.SUPER_ADMIN, Role.TRAINER)
  departments(@Req() req: { user: { organizationId: string } }) {
    return this.svc.listDepartments(req.user.organizationId);
  }

  @Post('departments')
  @Roles(Role.SUPER_ADMIN, Role.TRAINER)
  createDepartment(@Req() req: { user: { organizationId: string } }, @Body() body: { name: string }) {
    return this.svc.createDepartment(req.user.organizationId, body.name);
  }

  @Get('audit-logs')
  @Roles(Role.SUPER_ADMIN)
  auditLogs(@Req() req: { user: { organizationId: string } }) {
    return this.svc.auditLogs(req.user.organizationId);
  }

  @Get('webhooks/deliveries')
  @Roles(Role.SUPER_ADMIN)
  webhookDeliveries(@Req() req: { user: { organizationId: string } }) {
    return this.webhookSvc.listDeliveries(req.user.organizationId);
  }
}
