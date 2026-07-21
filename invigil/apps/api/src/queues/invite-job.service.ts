import { BadRequestException, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { InviteJobPayload } from './invite.processor';
import { EmailQueueService } from './email-queue.service';

type SessionInviteContext = {
  id: string;
  title: string;
  startsAt: Date;
  capacity: number;
  assessment: { title: string };
  organization: { name: string };
};

@Injectable()
export class InviteJobService {
  constructor(
    private prisma: PrismaService,
    private email: EmailQueueService,
    private jwt: JwtService,
  ) {}

  async processBatch(data: InviteJobPayload) {
    const session = await this.prisma.assessmentSession.findFirst({
      where: { id: data.sessionId, organizationId: data.orgId },
      include: { assessment: { select: { title: true } }, organization: { select: { name: true } } },
    });
    if (!session) throw new BadRequestException('Session not found');

    const results = { invited: 0, enrolled: 0, created: 0, skipped: 0, errors: [] as string[] };
    const seen = new Set<string>();

    for (const candidate of data.candidates) {
      const email = this.normalizeEmail(candidate.email);
      if (seen.has(email)) {
        results.skipped++;
        continue;
      }
      seen.add(email);
      try {
        const { user, created, setupUrl } = await this.findOrCreateCandidate(data.orgId, { ...candidate, email });
        const enrolled = await this.enrollCandidate(session, user.id);
        if (created) results.created++;
        if (enrolled) results.enrolled++;
        await this.email.send(this.inviteEmail(session, user.email, user.name, data.message, setupUrl));
        results.invited++;
        await this.pause(50);
      } catch (e) {
        results.errors.push(`${email}: ${e instanceof Error ? e.message : 'Invite failed'}`);
      }
    }
    return results;
  }

  findOrCreateCandidatePublic(orgId: string, candidate: { name?: string; email: string }) {
    return this.findOrCreateCandidate(orgId, candidate);
  }

  enrollCandidatePublic(sessionId: string, capacity: number, candidateId: string) {
    return this.enrollCandidate(
      { id: sessionId, capacity, title: '', startsAt: new Date(), assessment: { title: '' }, organization: { name: '' } },
      candidateId,
    );
  }

  private normalizeEmail(email?: string) {
    const normalized = String(email || '').toLowerCase().trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) throw new BadRequestException('Invalid candidate email');
    return normalized;
  }

  private async findOrCreateCandidate(orgId: string, candidate: { name?: string; email: string }) {
    const email = this.normalizeEmail(candidate.email);
    let user = await this.prisma.user.findFirst({ where: { organizationId: orgId, email } });
    let created = false;
    let setupUrl: string | undefined;
    if (!user) {
      const tempPassword = randomUUID().replace(/-/g, '').slice(0, 16);
      user = await this.prisma.user.create({
        data: {
          organizationId: orgId,
          name: candidate.name?.trim() || email.split('@')[0],
          email,
          role: 'CANDIDATE',
          passwordHash: await argon2.hash(tempPassword),
        },
      });
      created = true;
      setupUrl = await this.createPasswordSetupLink(user.id);
    }
    return { user, created, setupUrl };
  }

  private async createPasswordSetupLink(userId: string) {
    const tokenId = randomUUID();
    const token = this.jwt.sign({ sub: userId, jti: tokenId, purpose: 'password-reset' }, { expiresIn: '7d' });
    await this.prisma.passwordResetToken.create({
      data: {
        id: tokenId,
        userId,
        tokenHash: await argon2.hash(token),
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      },
    });
    const baseUrl = process.env.WEB_APP_URL || process.env.CORS_ORIGIN?.split(',')[0] || 'http://localhost:3000';
    return `${baseUrl.replace(/\/$/, '')}/login?resetToken=${encodeURIComponent(token)}`;
  }

  private async enrollCandidate(session: SessionInviteContext, candidateId: string) {
    const dup = await this.prisma.enrollment.findUnique({
      where: { sessionId_candidateId: { sessionId: session.id, candidateId } },
    });
    if (dup) return false;

    await this.prisma.$transaction(async (tx) => {
      const count = await tx.enrollment.count({ where: { sessionId: session.id } });
      if (count >= session.capacity) throw new BadRequestException('Session enrollment is full');
      await tx.enrollment.create({ data: { sessionId: session.id, candidateId } });
    });
    return true;
  }

  private inviteEmail(
    session: SessionInviteContext,
    to: string,
    name: string,
    message?: string,
    setupUrl?: string,
  ) {
    const appUrl = (process.env.APP_URL || process.env.CORS_ORIGIN?.split(',')[0] || 'http://localhost:3000').trim();
    const loginUrl = `${appUrl.replace(/\/$/, '')}/login`;
    const startsAt = session.startsAt.toISOString();

    return {
      to,
      subject: `Invitation: ${session.assessment.title}`,
      text: [
        `Hi ${name},`,
        '',
        `You are invited to "${session.assessment.title}" in session "${session.title}" by ${session.organization.name}.`,
        `Starts: ${startsAt}`,
        setupUrl ? `Set your password: ${setupUrl}` : 'Sign in with your existing password or email OTP.',
        `Sign in: ${loginUrl}`,
        message ? `Message: ${message}` : '',
      ].filter(Boolean).join('\n'),
      html: [
        `<p>Hi ${this.escapeHtml(name)},</p>`,
        `<p>You are invited to <strong>${this.escapeHtml(session.assessment.title)}</strong>.</p>`,
        `<p><strong>Session:</strong> ${this.escapeHtml(session.title)}<br/><strong>Starts:</strong> ${startsAt}</p>`,
        message ? `<p>${this.escapeHtml(message)}</p>` : '',
        setupUrl
          ? `<p><a href="${this.escapeHtml(setupUrl)}">Set your password</a> (required for first login)</p>`
          : '<p>Sign in with your existing password or use email OTP.</p>',
        `<p><a href="${this.escapeHtml(loginUrl)}">Open Invigil</a></p>`,
      ].filter(Boolean).join(''),
    };
  }

  private pause(ms: number) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private escapeHtml(value: string) {
    return value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }
}
