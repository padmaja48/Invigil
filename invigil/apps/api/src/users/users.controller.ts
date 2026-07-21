import { Body, Controller, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Roles } from '../common/decorators/roles.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { UsersService } from './users.service';

@ApiTags('users')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Controller('users')
export class UsersController {
  constructor(private users: UsersService) {}

  @Get()
  @Roles(Role.SUPER_ADMIN, Role.TRAINER)
  list(@Req() req: { user: { organizationId: string } }, @Query('role') role?: Role) {
    return this.users.findByOrg(req.user.organizationId, role);
  }

  @Post('bulk-import')
  @Roles(Role.SUPER_ADMIN, Role.TRAINER)
  bulkImport(@Req() req: { user: { organizationId: string } }, @Body() body: { candidates: { name: string; email: string }[] }) {
    return this.users.bulkImport(req.user.organizationId, body.candidates || []);
  }

  @Patch(':id/active')
  @Roles(Role.SUPER_ADMIN, Role.TRAINER)
  setActive(@Param('id') id: string, @Req() req: { user: { organizationId: string } }, @Body() body: { isActive: boolean }) {
    return this.users.setActive(id, req.user.organizationId, body.isActive);
  }

  @Patch(':id/assignment')
  @Roles(Role.SUPER_ADMIN, Role.TRAINER)
  assign(@Param('id') id: string, @Req() req: { user: { organizationId: string } }, @Body() body: { departmentId?: string | null; batchId?: string | null }) {
    return this.users.assign(id, req.user.organizationId, body);
  }
}
