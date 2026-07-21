import { Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { PDFDocument, PDFFont, PDFPage, RGB, StandardFonts, rgb } from 'pdf-lib';
import * as QRCode from 'qrcode';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';

type CertificateResult = {
  id: string;
  certificateUrl: string | null;
  totalScore: number | null;
  maxScore: number | null;
  publishedAt: Date | null;
  attempt: {
    integrityScore: number;
    candidate: { name: string; email?: string };
    session: {
      assessment: { title: string };
      organization: { name: string };
    };
  };
};

@Injectable()
export class CertificatesService {
  constructor(private prisma: PrismaService, private storage: StorageService) {}

  list(orgId: string) {
    return this.prisma.result.findMany({
      where: {
        status: 'PUBLISHED',
        attempt: { session: { organizationId: orgId } },
      },
      include: {
        attempt: {
          include: {
            candidate: { select: { id: true, name: true, email: true } },
            session: { include: { assessment: { select: { title: true } } } },
          },
        },
      },
      orderBy: { publishedAt: 'desc' },
    });
  }

  myCertificates(candidateId: string) {
    return this.prisma.result.findMany({
      where: {
        status: 'PUBLISHED',
        certificateUrl: { not: null },
        attempt: { candidateId },
      },
      include: {
        attempt: {
          include: {
            session: { include: { assessment: { select: { title: true } } } },
          },
        },
      },
      orderBy: { publishedAt: 'desc' },
    });
  }

  async issue(resultId: string, orgId: string) {
    const result = await this.prisma.result.findFirst({
      where: {
        id: resultId,
        status: 'PUBLISHED',
        attempt: { session: { organizationId: orgId } },
      },
      include: this.certificateInclude(),
    });
    if (!result) throw new NotFoundException('Published result not found');

    const code = result.certificateUrl || randomBytes(8).toString('hex');
    const updated = await this.prisma.result.update({
      where: { id: resultId },
      data: { certificateUrl: code },
      include: this.certificateInclude(),
    });
    await this.ensurePdf(updated as CertificateResult, code);

    return {
      id: updated.id,
      verificationCode: code,
      certificateDownloadUrl: this.downloadUrl(code),
      candidate: updated.attempt.candidate.name,
      assessment: updated.attempt.session.assessment.title,
      score: updated.totalScore,
      maxScore: updated.maxScore,
      issuedAt: updated.publishedAt,
    };
  }

  async verify(code: string) {
    const result = await this.prisma.result.findFirst({
      where: { certificateUrl: code, status: 'PUBLISHED' },
      include: this.certificateInclude(),
    });
    if (!result) throw new NotFoundException('Certificate not found or invalid');
    return {
      valid: true,
      candidate: result.attempt.candidate.name,
      assessment: result.attempt.session.assessment.title,
      organization: result.attempt.session.organization.name,
      score: result.totalScore,
      maxScore: result.maxScore,
      integrityScore: result.attempt.integrityScore,
      issuedAt: result.publishedAt,
      verificationCode: code,
      certificateDownloadUrl: this.downloadUrl(code),
    };
  }

  async pdfForCode(code: string) {
    const result = await this.prisma.result.findFirst({
      where: { certificateUrl: code, status: 'PUBLISHED' },
      include: this.certificateInclude(),
    });
    if (!result) throw new NotFoundException('Certificate not found or invalid');
    const path = await this.ensurePdf(result as CertificateResult, code);
    return {
      path,
      filename: `${this.slug(result.attempt.candidate.name)}-${code}.pdf`,
    };
  }

  async autoIssueOnPublish(resultId: string) {
    const result = await this.prisma.result.findUnique({
      where: { id: resultId },
      include: this.certificateInclude(),
    });
    if (!result || result.status !== 'PUBLISHED') return;
    const code = result.certificateUrl || randomBytes(8).toString('hex');
    const updated = result.certificateUrl
      ? result
      : await this.prisma.result.update({
          where: { id: resultId },
          data: { certificateUrl: code },
          include: this.certificateInclude(),
        });
    await this.ensurePdf(updated as CertificateResult, code);
  }

  private certificateInclude() {
    return {
      attempt: {
        include: {
          candidate: { select: { name: true, email: true } },
          session: {
            include: {
              assessment: { select: { title: true } },
              organization: { select: { name: true } },
            },
          },
        },
      },
    } as const;
  }

  private async ensurePdf(result: CertificateResult, code: string) {
    const key = this.pdfKey(code);
    if (await this.storage.exists(key)) return key;
    const bytes = await this.generatePdf(result, code);
    await this.storage.upload(key, Buffer.from(bytes), 'application/pdf');
    return key;
  }

  private async generatePdf(result: CertificateResult, code: string) {
    const pdf = await PDFDocument.create();
    const page = pdf.addPage([842, 595]);
    const { width, height } = page.getSize();
    const regular = await pdf.embedFont(StandardFonts.Helvetica);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    const accent = rgb(0.05, 0.55, 0.5);
    const dark = rgb(0.08, 0.1, 0.13);
    const muted = rgb(0.38, 0.43, 0.5);

    page.drawRectangle({ x: 28, y: 28, width: width - 56, height: height - 56, borderColor: accent, borderWidth: 3 });
    page.drawRectangle({ x: 42, y: 42, width: width - 84, height: height - 84, borderColor: rgb(0.82, 0.88, 0.88), borderWidth: 1 });

    this.centerText(page, result.attempt.session.organization.name, width / 2, height - 92, 18, bold, accent);
    this.centerText(page, 'Certificate of Completion', width / 2, height - 145, 34, bold, dark);
    this.centerText(page, 'This certifies that', width / 2, height - 192, 14, regular, muted);
    this.centerText(page, result.attempt.candidate.name, width / 2, height - 238, 30, bold, dark);
    this.centerText(page, 'has successfully completed', width / 2, height - 276, 14, regular, muted);
    this.centerText(page, result.attempt.session.assessment.title, width / 2, height - 318, 22, bold, dark);

    const score = result.totalScore != null && result.maxScore != null ? `${result.totalScore}/${result.maxScore}` : 'Published';
    const issued = result.publishedAt ? result.publishedAt.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }) : new Date().toLocaleDateString('en-US');
    page.drawText(`Score: ${score}`, { x: 150, y: 190, size: 13, font: bold, color: dark });
    page.drawText(`Issued: ${issued}`, { x: 150, y: 166, size: 13, font: regular, color: dark });
    page.drawText(`Verification code: ${code}`, { x: 150, y: 142, size: 12, font: regular, color: muted });

    const verifyUrl = this.verifyUrl(code);
    const qrDataUrl = await QRCode.toDataURL(verifyUrl, { margin: 1, width: 180 });
    const qrBytes = await this.dataUrlBytes(qrDataUrl);
    const qrImage = await pdf.embedPng(qrBytes);
    page.drawImage(qrImage, { x: width - 235, y: 125, width: 120, height: 120 });
    page.drawText('Scan to verify', { x: width - 224, y: 105, size: 11, font: regular, color: muted });

    page.drawLine({ start: { x: 145, y: 108 }, end: { x: 345, y: 108 }, thickness: 1, color: muted });
    page.drawText('Authorized issuer', { x: 182, y: 88, size: 11, font: regular, color: muted });
    page.drawText(verifyUrl, { x: 145, y: 58, size: 9, font: regular, color: muted });

    return pdf.save();
  }

  private centerText(page: PDFPage, text: string, x: number, y: number, size: number, font: PDFFont, color: RGB) {
    const textWidth = font.widthOfTextAtSize(text, size);
    page.drawText(text, { x: x - textWidth / 2, y, size, font, color });
  }

  private async dataUrlBytes(dataUrl: string) {
    return Buffer.from(dataUrl.split(',')[1] || '', 'base64');
  }

  private verifyUrl(code: string) {
    const appUrl = (process.env.APP_URL || process.env.CORS_ORIGIN?.split(',')[0] || 'http://localhost:3000').trim().replace(/\/$/, '');
    return `${appUrl}/certificates/verify/${code}`;
  }

  private downloadUrl(code: string) {
    return `/v1/certificates/${code}/download`;
  }

  private pdfKey(code: string) {
    return `certificates/${this.slug(code)}.pdf`;
  }

  private slug(value: string) {
    return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'certificate';
  }

  async readPdf(keyOrPath: string) {
    if (keyOrPath.startsWith('certificates/')) {
      return this.storage.download(keyOrPath);
    }
    const { readFile } = await import('fs/promises');
    return readFile(keyOrPath);
  }
}
