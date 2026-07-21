import { Body, Controller, Delete, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Roles } from '../common/decorators/roles.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { BatchesService } from './batches.service';

@ApiTags('batches')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Controller('batches')
export class BatchesController {
  constructor(private svc: BatchesService) {}

  @Get()
  @Roles(Role.SUPER_ADMIN, Role.TRAINER)
  list(@Req() req: { user: { organizationId: string } }) {
    return this.svc.list(req.user.organizationId);
  }

  @Post()
  @Roles(Role.SUPER_ADMIN, Role.TRAINER)
  create(@Req() req: { user: { organizationId: string } }, @Body() body: { name: string; code?: string; departmentId?: string }) {
    return this.svc.create(req.user.organizationId, body);
  }

  @Delete(':id')
  @Roles(Role.SUPER_ADMIN, Role.TRAINER)
  remove(@Param('id') id: string, @Req() req: { user: { organizationId: string } }) {
    return this.svc.remove(id, req.user.organizationId);
  }
}
