import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Roles } from '../common/decorators/roles.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { JudgeService, TestCase } from './judge.service';

@ApiTags('judge')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Controller('judge')
export class JudgeController {
  constructor(private judge: JudgeService) {}

  @Post('coding/run')
  @Roles(Role.CANDIDATE, Role.SUPER_ADMIN, Role.TRAINER)
  runCoding(@Body() body: { code: string; language?: string; testCases: TestCase[]; publicOnly?: boolean }) {
    return this.judge.runCoding(body.code, body.testCases || [], body.publicOnly ?? true, body.language);
  }

  @Post('sql/run')
  @Roles(Role.CANDIDATE, Role.SUPER_ADMIN, Role.TRAINER)
  runSql(@Body() body: { answer: string; expected: string }) {
    return this.judge.runSql(body.answer, body.expected);
  }
}
