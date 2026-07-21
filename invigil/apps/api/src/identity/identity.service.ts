import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { mkdir, readFile, writeFile } from 'fs/promises';
import { extname, join } from 'path';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';

type ImageInput = string;
type ScanImages = { front: ImageInput; left: ImageInput; right: ImageInput; desk: ImageInput };
type VerificationRow = {
  id: string;
  status: string;
  createdAt: Date;
  reviewedAt: Date | null;
  rejectionReason: string | null;
  selfiePath: string;
  idDocumentPath: string;
  user?: { id: string; name: string; email: string };
  reviewer?: { id: string; name: string; email: string } | null;
  session?: { id: string; title: string; organizationId: string; assessment: { title: string } };
};

const VALID_IDENTITY_STATUSES = new Set(['PENDING', 'APPROVED', 'REJECTED']);
const IMAGE_ROOT = join(process.cwd(), 'uploads', 'identity');

@Injectable()
export class IdentityService {
  constructor(private prisma: PrismaService) {}

  async submitIdentity(userId: string, data: { sessionId: string; selfieImage: ImageInput; idDocumentImage: ImageInput }) {
    await this.assertEnrolled(userId, data.sessionId);
    const base = join(IMAGE_ROOT, data.sessionId, userId, 'identity', randomUUID());
    const [selfiePath, idDocumentPath] = await Promise.all([
      this.storeImage(base, 'selfie', data.selfieImage),
      this.storeImage(base, 'id-document', data.idDocumentImage),
    ]);

    const verification = await this.prisma.identityVerification.create({
      data: {
        userId,
        sessionId: data.sessionId,
        status: 'PENDING',
        selfiePath,
        idDocumentPath,
      },
      include: this.verificationInclude(),
    });
    return this.toVerificationResponse(verification);
  }

  async submitEnvironmentScan(userId: string, sessionId: string, images: ScanImages) {
    await this.assertEnrolled(userId, sessionId);
    for (const key of ['front', 'left', 'right', 'desk'] as const) {
      if (!images[key]) throw new BadRequestException(`${key} image is required`);
    }

    const base = join(IMAGE_ROOT, sessionId, userId, 'environment', randomUUID());
    const [frontPath, leftPath, rightPath, deskPath] = await Promise.all([
      this.storeImage(base, 'front', images.front),
      this.storeImage(base, 'left', images.left),
      this.storeImage(base, 'right', images.right),
      this.storeImage(base, 'desk', images.desk),
    ]);

    return this.prisma.environmentScan.create({
      data: { userId, sessionId, status: 'COMPLETED', frontPath, leftPath, rightPath, deskPath },
      select: { id: true, status: true, createdAt: true },
    });
  }

  async candidateStatus(userId: string, sessionId: string) {
    await this.assertEnrolled(userId, sessionId);
    const [identity, environmentScan, session] = await Promise.all([
      this.latestIdentity(userId, sessionId),
      this.latestEnvironmentScan(userId, sessionId),
      this.prisma.assessmentSession.findUnique({
        where: { id: sessionId },
        select: { assessment: { select: { practiceMode: true, lockdownRules: true } } },
      }),
    ]);
    const requirements = this.precheckRequirements(session?.assessment);
    return {
      identity: identity ? { id: identity.id, status: identity.status, createdAt: identity.createdAt, rejectionReason: identity.rejectionReason } : null,
      environmentScan: environmentScan ? { id: environmentScan.id, status: environmentScan.status, createdAt: environmentScan.createdAt } : null,
      requirements,
    };
  }

  async listVerifications(status = 'PENDING') {
    const normalized = status.toUpperCase();
    if (!VALID_IDENTITY_STATUSES.has(normalized)) throw new BadRequestException('Invalid status');
    const rows = await this.prisma.identityVerification.findMany({
      where: { status: normalized },
      include: this.verificationInclude(),
      orderBy: { createdAt: 'asc' },
      take: 50,
    });
    return Promise.all(rows.map((row) => this.toVerificationResponse(row, true)));
  }

  async reviewVerification(id: string, reviewerId: string, data: { status: string; rejectionReason?: string }) {
    const status = data.status.toUpperCase();
    if (!['APPROVED', 'REJECTED'].includes(status)) throw new BadRequestException('Status must be APPROVED or REJECTED');
    const current = await this.prisma.identityVerification.findUnique({ where: { id } });
    if (!current) throw new NotFoundException('Identity verification not found');
    const updated = await this.prisma.identityVerification.update({
      where: { id },
      data: {
        status,
        reviewedById: reviewerId,
        reviewedAt: new Date(),
        rejectionReason: status === 'REJECTED' ? data.rejectionReason || 'Rejected by reviewer' : null,
      },
      include: this.verificationInclude(),
    });
    await this.prisma.auditLog.create({
      data: {
        organizationId: updated.session.organizationId,
        actorId: reviewerId,
        action: `identity.${status.toLowerCase()}`,
        entity: 'IdentityVerification',
        entityId: id,
        detail: updated.rejectionReason || undefined,
      },
    });
    return this.toVerificationResponse(updated, true);
  }

  async canStart(sessionId: string, candidateId: string, rules: { requireIdentity?: boolean; requireEnvironmentScan?: boolean }) {
    const [identity, environmentScan] = await Promise.all([
      rules.requireIdentity ? this.latestIdentity(candidateId, sessionId) : null,
      rules.requireEnvironmentScan ? this.latestEnvironmentScan(candidateId, sessionId) : null,
    ]);

    if (rules.requireIdentity) {
      if (!identity || !['PENDING', 'APPROVED'].includes(identity.status)) {
        throw new ForbiddenException('Identity verification required');
      }
    }
    if (rules.requireEnvironmentScan && !environmentScan) {
      throw new ForbiddenException('Environment scan required');
    }

    return {
      identityVerified: identity?.status === 'APPROVED',
      environmentScanned: !!environmentScan,
    };
  }

  private latestIdentity(userId: string, sessionId: string) {
    return this.prisma.identityVerification.findFirst({
      where: { userId, sessionId },
      orderBy: { createdAt: 'desc' },
    });
  }

  private latestEnvironmentScan(userId: string, sessionId: string) {
    return this.prisma.environmentScan.findFirst({
      where: { userId, sessionId, status: 'COMPLETED' },
      orderBy: { createdAt: 'desc' },
    });
  }

  private async assertEnrolled(userId: string, sessionId: string) {
    const enrollment = await this.prisma.enrollment.findUnique({ where: { sessionId_candidateId: { sessionId, candidateId: userId } } });
    if (!enrollment) throw new ForbiddenException('Not enrolled');
  }

  private precheckRequirements(assessment?: { practiceMode: boolean; lockdownRules: unknown } | null) {
    if (!assessment || assessment.practiceMode || !assessment.lockdownRules || typeof assessment.lockdownRules !== 'object') {
      return { requireIdentity: false, requireEnvironmentScan: false };
    }
    const rules = assessment.lockdownRules as { requireIdentity?: boolean; requireEnvironmentScan?: boolean };
    return {
      requireIdentity: !!rules.requireIdentity,
      requireEnvironmentScan: !!rules.requireEnvironmentScan,
    };
  }

  private async storeImage(baseDir: string, name: string, input: ImageInput) {
    const { buffer, extension } = this.decodeImage(input);
    await mkdir(baseDir, { recursive: true });
    const filePath = join(baseDir, `${name}-${Date.now()}${extension}`);
    await writeFile(filePath, buffer, { flag: 'wx' });
    return filePath;
  }

  private decodeImage(input: ImageInput) {
    const match = /^data:(image\/(?:png|jpeg|jpg|webp));base64,(.+)$/i.exec(input.trim());
    const mime = match?.[1]?.toLowerCase();
    const raw = match?.[2] || input.trim();
    const buffer = Buffer.from(raw, 'base64');
    if (!buffer.length || buffer.length > 6 * 1024 * 1024) throw new BadRequestException('Invalid image size');
    const signature = buffer.subarray(0, 12).toString('hex');
    const isPng = signature.startsWith('89504e47');
    const isJpeg = signature.startsWith('ffd8ff');
    const isWebp = buffer.subarray(8, 12).toString('ascii') === 'WEBP';
    if (!isPng && !isJpeg && !isWebp) throw new BadRequestException('Unsupported image format');
    const extension = mime?.includes('png') || isPng ? '.png' : mime?.includes('webp') || isWebp ? '.webp' : '.jpg';
    return { buffer, extension };
  }

  private verificationInclude() {
    return {
      user: { select: { id: true, name: true, email: true } },
      reviewer: { select: { id: true, name: true, email: true } },
      session: { select: { id: true, title: true, organizationId: true, assessment: { select: { title: true } } } },
    } as const;
  }

  private async toVerificationResponse(
    row: VerificationRow | null,
    includeImages = false,
  ) {
    if (!row) return null;
    const response: Record<string, unknown> = {
      id: row.id,
      status: row.status,
      createdAt: row.createdAt,
      reviewedAt: row.reviewedAt,
      rejectionReason: row.rejectionReason,
      user: row.user,
      reviewer: row.reviewer,
      session: row.session,
    };
    if (includeImages) {
      response.images = {
        selfie: await this.fileToDataUrl(row.selfiePath),
        idDocument: await this.fileToDataUrl(row.idDocumentPath),
      };
    }
    return response;
  }

  private async fileToDataUrl(filePath: string) {
    const ext = extname(filePath).toLowerCase();
    const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    const buffer = await readFile(filePath);
    return `data:${mime};base64,${buffer.toString('base64')}`;
  }
}
