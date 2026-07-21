import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role, QuestionType } from '@prisma/client';
import { Roles } from '../common/decorators/roles.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { AssessmentsService, BankItemInput } from './assessments.service';

@ApiTags('question-bank')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Controller('question-bank')
export class QuestionBankController {
  constructor(private svc: AssessmentsService) {}

  @Get()
  @Roles(Role.SUPER_ADMIN, Role.TRAINER)
  list(
    @Req() req: { user: { organizationId: string } },
    @Query('type') type?: QuestionType,
    @Query('q') q?: string,
  ) {
    return this.svc.listBank(req.user.organizationId, type, q);
  }

  @Get(':id')
  @Roles(Role.SUPER_ADMIN, Role.TRAINER)
  get(@Param('id') id: string, @Req() req: { user: { organizationId: string } }) {
    return this.svc.getBankItem(id, req.user.organizationId);
  }

  @Post()
  @Roles(Role.SUPER_ADMIN, Role.TRAINER)
  create(@Req() req: { user: { id: string; organizationId: string } }, @Body() body: BankItemInput) {
    return this.svc.addToBank(req.user.organizationId, req.user.id, body);
  }

  @Post('import')
  @Roles(Role.SUPER_ADMIN, Role.TRAINER)
  importQuestions(
    @Req() req: { user: { id: string; organizationId: string } },
    @Body() body: { format: 'csv' | 'json' | 'xlsx'; content: string; filename?: string },
  ) {
    return this.svc.importBankItems(req.user.organizationId, req.user.id, body);
  }

  @Patch(':id')
  @Roles(Role.SUPER_ADMIN, Role.TRAINER)
  update(@Param('id') id: string, @Req() req: { user: { organizationId: string } }, @Body() body: Partial<BankItemInput>) {
    return this.svc.updateBankItem(id, req.user.organizationId, body);
  }

  @Delete(':id')
  @Roles(Role.SUPER_ADMIN, Role.TRAINER)
  remove(@Param('id') id: string, @Req() req: { user: { organizationId: string } }) {
    return this.svc.deleteBankItem(id, req.user.organizationId);
  }
}
