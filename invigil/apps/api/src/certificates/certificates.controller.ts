import { Controller, Get, Param, Post, Req, Res, UseGuards } from '@nestjs/common';
import { Response } from 'express';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Roles } from '../common/decorators/roles.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { Public } from '../common/decorators/public.decorator';
import { CertificatesService } from './certificates.service';

@ApiTags('certificates')
@Controller('certificates')
export class CertificatesController {
  constructor(private svc: CertificatesService) {}

  @Public()
  @Get('verify/:code')
  verify(@Param('code') code: string) {
    return this.svc.verify(code);
  }

  @Public()
  @Get(':code/download')
  async download(@Param('code') code: string, @Res() res: Response) {
    const pdf = await this.svc.pdfForCode(code);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${pdf.filename}"`);
    res.send(await this.svc.readPdf(pdf.path));
  }

  @ApiBearerAuth()
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Get('mine')
  @Roles(Role.CANDIDATE)
  mine(@Req() req: { user: { id: string } }) {
    return this.svc.myCertificates(req.user.id);
  }

  @ApiBearerAuth()
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Get()
  @Roles(Role.SUPER_ADMIN, Role.TRAINER)
  list(@Req() req: { user: { organizationId: string } }) {
    return this.svc.list(req.user.organizationId);
  }

  @ApiBearerAuth()
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Post('issue/:resultId')
  @Roles(Role.SUPER_ADMIN, Role.TRAINER)
  issue(@Param('resultId') resultId: string, @Req() req: { user: { organizationId: string } }) {
    return this.svc.issue(resultId, req.user.organizationId);
  }
}
