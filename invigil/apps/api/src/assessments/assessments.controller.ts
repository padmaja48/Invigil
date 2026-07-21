import { Body, Controller, Delete, Get, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Roles } from '../common/decorators/roles.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { AssessmentInput, AssessmentsService, BankItemInput } from './assessments.service';

@ApiTags('assessments')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Controller('assessments')
export class AssessmentsController {
  constructor(private svc: AssessmentsService) {}

  @Get()
  @Roles(Role.SUPER_ADMIN, Role.TRAINER, Role.INVIGILATOR, Role.OBSERVER)
  list(@Req() req: { user: { organizationId: string } }) {
    return this.svc.list(req.user.organizationId);
  }

  @Get(':id')
  @Roles(Role.SUPER_ADMIN, Role.TRAINER, Role.INVIGILATOR)
  get(@Param('id') id: string) {
    return this.svc.get(id);
  }

  @Post()
  @Roles(Role.SUPER_ADMIN, Role.TRAINER)
  create(@Req() req: { user: { organizationId: string; id: string } }, @Body() body: AssessmentInput & { title: string }) {
    return this.svc.create(req.user.organizationId, req.user.id, body);
  }

  @Patch(':id')
  @Roles(Role.SUPER_ADMIN, Role.TRAINER)
  update(@Param('id') id: string, @Req() req: { user: { organizationId: string } }, @Body() body: AssessmentInput) {
    return this.svc.update(id, req.user.organizationId, body);
  }

  @Delete(':id')
  @Roles(Role.SUPER_ADMIN, Role.TRAINER)
  remove(@Param('id') id: string, @Req() req: { user: { organizationId: string } }) {
    return this.svc.remove(id, req.user.organizationId);
  }

  @Post(':id/questions')
  @Roles(Role.SUPER_ADMIN, Role.TRAINER)
  addQuestion(@Param('id') id: string, @Req() req: { user: { organizationId: string } }, @Body() body: BankItemInput & { sectionId?: string }) {
    return this.svc.addQuestion(id, req.user.organizationId, body);
  }

  @Post(':id/from-bank')
  @Roles(Role.SUPER_ADMIN, Role.TRAINER)
  addFromBank(@Param('id') id: string, @Req() req: { user: { organizationId: string } }, @Body() body: { bankItemId: string; sectionId?: string | null }) {
    return this.svc.addFromBank(id, req.user.organizationId, body.bankItemId, body.sectionId || undefined);
  }

  @Patch(':id/questions/:questionId')
  @Roles(Role.SUPER_ADMIN, Role.TRAINER)
  updateQuestion(@Param('id') id: string, @Param('questionId') questionId: string, @Req() req: { user: { organizationId: string } }, @Body() body: { sectionId?: string | null }) {
    return this.svc.updateQuestion(id, questionId, req.user.organizationId, body);
  }

  @Delete(':id/questions/:questionId')
  @Roles(Role.SUPER_ADMIN, Role.TRAINER)
  removeQuestion(@Param('id') id: string, @Param('questionId') questionId: string, @Req() req: { user: { organizationId: string } }) {
    return this.svc.removeQuestion(id, questionId, req.user.organizationId);
  }

  @Get(':id/sections')
  @Roles(Role.SUPER_ADMIN, Role.TRAINER, Role.INVIGILATOR)
  listSections(@Param('id') id: string, @Req() req: { user: { organizationId: string } }) {
    return this.svc.listSections(id, req.user.organizationId);
  }

  @Post(':id/sections')
  @Roles(Role.SUPER_ADMIN, Role.TRAINER)
  createSection(@Param('id') id: string, @Req() req: { user: { organizationId: string } }, @Body() body: { title: string; durationMins?: number | null; instructions?: string | null; orderIndex?: number }) {
    return this.svc.createSection(id, req.user.organizationId, body);
  }

  @Patch(':id/sections/:sectionId')
  @Roles(Role.SUPER_ADMIN, Role.TRAINER)
  updateSection(@Param('id') id: string, @Param('sectionId') sectionId: string, @Req() req: { user: { organizationId: string } }, @Body() body: Partial<{ title: string; durationMins: number | null; instructions: string | null; orderIndex: number }>) {
    return this.svc.updateSection(id, sectionId, req.user.organizationId, body);
  }

  @Delete(':id/sections/:sectionId')
  @Roles(Role.SUPER_ADMIN, Role.TRAINER)
  deleteSection(@Param('id') id: string, @Param('sectionId') sectionId: string, @Req() req: { user: { organizationId: string } }) {
    return this.svc.deleteSection(id, sectionId, req.user.organizationId);
  }

  @Get(':id/pools')
  @Roles(Role.SUPER_ADMIN, Role.TRAINER)
  listPools(@Param('id') id: string, @Req() req: { user: { organizationId: string } }) {
    return this.svc.listPools(id, req.user.organizationId);
  }

  @Post(':id/pools')
  @Roles(Role.SUPER_ADMIN, Role.TRAINER)
  createPool(@Param('id') id: string, @Req() req: { user: { organizationId: string } }, @Body() body: { name: string; pickCount?: number }) {
    return this.svc.createPool(id, req.user.organizationId, body);
  }

  @Post(':id/pools/:poolId/items')
  @Roles(Role.SUPER_ADMIN, Role.TRAINER)
  addPoolItem(@Param('poolId') poolId: string, @Req() req: { user: { organizationId: string } }, @Body() body: { bankItemId: string }) {
    return this.svc.addPoolItem(poolId, req.user.organizationId, body.bankItemId);
  }

  @Delete(':id/pools/:poolId')
  @Roles(Role.SUPER_ADMIN, Role.TRAINER)
  deletePool(@Param('poolId') poolId: string, @Req() req: { user: { organizationId: string } }) {
    return this.svc.deletePool(poolId, req.user.organizationId);
  }

  @Delete(':id/pools/:poolId/items/:itemId')
  @Roles(Role.SUPER_ADMIN, Role.TRAINER)
  removePoolItem(@Param('itemId') itemId: string, @Req() req: { user: { organizationId: string } }) {
    return this.svc.removePoolItem(itemId, req.user.organizationId);
  }
}
