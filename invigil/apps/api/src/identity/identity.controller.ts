import { Body, Controller, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsIn, IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { Role } from '@prisma/client';
import { Roles } from '../common/decorators/roles.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { IdentityService } from './identity.service';

class VerifyIdentityDto {
  @IsString() @IsNotEmpty() sessionId: string;
  @IsString() @IsNotEmpty() selfieImage: string;
  @IsString() @IsNotEmpty() idDocumentImage: string;
}

class EnvironmentScanDto {
  @IsString() @IsNotEmpty() sessionId: string;
  @IsString() @IsNotEmpty() front: string;
  @IsString() @IsNotEmpty() left: string;
  @IsString() @IsNotEmpty() right: string;
  @IsString() @IsNotEmpty() desk: string;
}

class ReviewIdentityDto {
  @IsString() @IsIn(['APPROVED', 'REJECTED']) status: string;
  @IsOptional() @IsString() rejectionReason?: string;
}

@ApiTags('identity')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Controller('identity')
export class IdentityController {
  constructor(private identity: IdentityService) {}

  @Post('verify')
  @Roles(Role.CANDIDATE)
  verify(@Req() req: { user: { id: string } }, @Body() dto: VerifyIdentityDto) {
    return this.identity.submitIdentity(req.user.id, dto);
  }

  @Post('environment-scan')
  @Roles(Role.CANDIDATE)
  environmentScan(@Req() req: { user: { id: string } }, @Body() dto: EnvironmentScanDto) {
    return this.identity.submitEnvironmentScan(req.user.id, dto.sessionId, dto);
  }

  @Get('status/:sessionId')
  @Roles(Role.CANDIDATE)
  status(@Req() req: { user: { id: string } }, @Param('sessionId') sessionId: string) {
    return this.identity.candidateStatus(req.user.id, sessionId);
  }

  @Get('verifications')
  @Roles(Role.SUPER_ADMIN, Role.INVIGILATOR)
  verifications(@Query('status') status?: string) {
    return this.identity.listVerifications(status || 'PENDING');
  }

  @Patch('verifications/:id')
  @Roles(Role.SUPER_ADMIN, Role.INVIGILATOR)
  review(@Param('id') id: string, @Req() req: { user: { id: string } }, @Body() dto: ReviewIdentityDto) {
    return this.identity.reviewVerification(id, req.user.id, dto);
  }
}

