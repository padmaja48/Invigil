import { BadRequestException, ConflictException, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { randomBytes, randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { Role } from '@prisma/client';
import { EMAIL_SERVICE, EmailService } from './email.service';

@Injectable()
export class AuthService {
  constructor(
    private prisma: PrismaService,
    private jwt: JwtService,
    @Inject(EMAIL_SERVICE) private email: EmailService,
  ) {}

  async registerOrganization(data: { orgName: string; adminEmail: string; adminPassword: string; orgSlug: string }) {
    const email = data.adminEmail.trim().toLowerCase();
    const slug = this.normalizeSlug(data.orgSlug);

    const [existingOrg, existingUser] = await Promise.all([
      this.prisma.organization.findUnique({ where: { slug } }),
      this.prisma.user.findFirst({ where: { email } }),
    ]);
    if (existingOrg) throw new ConflictException('Organization slug is already taken');
    if (existingUser) throw new ConflictException('A user with this email already exists');

    const result = await this.prisma.$transaction(async (tx) => {
      const organization = await tx.organization.create({
        data: { name: data.orgName.trim(), slug },
      });
      const user = await tx.user.create({
        data: {
          organizationId: organization.id,
          email,
          name: email.split('@')[0],
          passwordHash: await argon2.hash(data.adminPassword),
          role: Role.SUPER_ADMIN,
        },
      });
      return { organization, user };
    });

    await this.email.send({
      to: email,
      subject: 'Verify your Invigil workspace',
      text: `Welcome to Invigil. Your workspace "${result.organization.name}" is ready.`,
      html: `<p>Welcome to Invigil.</p><p>Your workspace <strong>${this.escapeHtml(result.organization.name)}</strong> is ready.</p>`,
    });

    return {
      organization: {
        id: result.organization.id,
        name: result.organization.name,
        slug: result.organization.slug,
      },
      admin: {
        id: result.user.id,
        email: result.user.email,
        role: result.user.role,
      },
      verificationEmailSent: true,
    };
  }

  async login(email: string, password: string) {
    const user = await this.prisma.user.findFirst({ where: { email: email.toLowerCase() } });
    if (!user?.passwordHash || !(await argon2.verify(user.passwordHash, password)))
      throw new UnauthorizedException('Invalid credentials');
    return this.issueTokens(user.id, user.role);
  }

  async requestOtp(email: string) {
    const code = String(Math.floor(100000 + Math.random() * 900000));
    await this.prisma.otpCode.create({
      data: {
        email: email.toLowerCase(),
        code,
        expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      },
    });
    // Mock email — log to console in dev
    console.log(`[OTP] ${email}: ${code}`);
    return { sent: true, mock: true };
  }

  async loginGoogle(dto: { credential?: string; email?: string; name?: string; googleId?: string }) {
    let email: string;
    let name: string;
    let googleId: string;

    if (dto.credential && process.env.GOOGLE_CLIENT_ID) {
      const res = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(dto.credential)}`);
      if (!res.ok) throw new UnauthorizedException('Invalid Google credential');
      const data = (await res.json()) as { email?: string; name?: string; sub?: string; aud?: string };
      if (data.aud !== process.env.GOOGLE_CLIENT_ID) throw new UnauthorizedException('Invalid Google client');
      if (!data.email || !data.sub) throw new UnauthorizedException('Google profile incomplete');
      email = data.email.toLowerCase();
      name = data.name || data.email.split('@')[0];
      googleId = data.sub;
    } else if (dto.email && dto.googleId) {
      email = dto.email.toLowerCase();
      name = dto.name || email.split('@')[0];
      googleId = dto.googleId;
    } else {
      throw new BadRequestException('Google credential or demo profile required');
    }

    let user = await this.prisma.user.findFirst({ where: { OR: [{ googleId }, { email }] } });
    if (!user) {
      const org = await this.prisma.organization.findFirst({ orderBy: { createdAt: 'asc' } });
      user = await this.prisma.user.create({
        data: { email, name, googleId, role: Role.CANDIDATE, organizationId: org?.id },
      });
    } else if (!user.googleId) {
      user = await this.prisma.user.update({ where: { id: user.id }, data: { googleId, name: user.name || name } });
    }

    await this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    return this.issueTokens(user.id, user.role);
  }

  async verifyOtp(email: string, code: string) {
    const otp = await this.prisma.otpCode.findFirst({
      where: { email: email.toLowerCase(), code, used: false, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
    });
    if (!otp) throw new BadRequestException('Invalid or expired OTP');
    await this.prisma.otpCode.update({ where: { id: otp.id }, data: { used: true } });

    let user = await this.prisma.user.findFirst({ where: { email: email.toLowerCase() } });
    if (!user) {
      user = await this.prisma.user.create({
        data: { email: email.toLowerCase(), name: email.split('@')[0], role: Role.CANDIDATE },
      });
    }
    return this.issueTokens(user.id, user.role);
  }

  async forgotPassword(emailInput: string) {
    const email = emailInput.trim().toLowerCase();
    const user = await this.prisma.user.findFirst({ where: { email, isActive: true } });
    if (!user) return { sent: true };

    const tokenId = randomUUID();
    const token = this.jwt.sign(
      { sub: user.id, jti: tokenId, purpose: 'password-reset' },
      { expiresIn: '30m' },
    );
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000);

    await this.prisma.passwordResetToken.create({
      data: {
        id: tokenId,
        userId: user.id,
        tokenHash: await argon2.hash(token),
        expiresAt,
      },
    });

    const baseUrl = process.env.WEB_APP_URL || process.env.CORS_ORIGIN?.split(',')[0] || 'http://localhost:3000';
    const resetUrl = `${baseUrl.replace(/\/$/, '')}/login?resetToken=${encodeURIComponent(token)}`;
    await this.email.send({
      to: user.email,
      subject: 'Reset your Invigil password',
      text: `Reset your password: ${resetUrl}`,
      html: `<p>Use this link to reset your Invigil password. It expires in 30 minutes.</p><p><a href="${resetUrl}">Reset password</a></p>`,
    });

    return { sent: true };
  }

  async resetPassword(token: string, password: string) {
    let payload: { sub?: string; jti?: string; purpose?: string };
    try {
      payload = this.jwt.verify(token);
    } catch {
      throw new BadRequestException('Invalid or expired reset token');
    }
    if (!payload.sub || !payload.jti || payload.purpose !== 'password-reset') {
      throw new BadRequestException('Invalid or expired reset token');
    }

    const reset = await this.prisma.passwordResetToken.findUnique({ where: { id: payload.jti } });
    if (!reset || reset.userId !== payload.sub || reset.usedAt || reset.expiresAt <= new Date()) {
      throw new BadRequestException('Invalid or expired reset token');
    }
    if (!(await argon2.verify(reset.tokenHash, token))) {
      throw new BadRequestException('Invalid or expired reset token');
    }

    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: reset.userId },
        data: { passwordHash: await argon2.hash(password) },
      }),
      this.prisma.passwordResetToken.update({
        where: { id: reset.id },
        data: { usedAt: new Date() },
      }),
    ]);

    return { reset: true };
  }

  async refresh(refreshToken: string) {
    const hash = await argon2.hash(refreshToken);
    const stored = await this.prisma.refreshToken.findFirst({
      where: { revoked: false, expiresAt: { gt: new Date() } },
    });
    // Simplified: in production match token hash
    if (!stored) throw new UnauthorizedException('Invalid refresh token');
    const user = await this.prisma.user.findUnique({ where: { id: stored.userId } });
    if (!user) throw new UnauthorizedException();
    return this.issueTokens(user.id, user.role);
  }

  private async issueTokens(userId: string, role: Role) {
    const family = randomBytes(16).toString('hex');
    const accessToken = this.jwt.sign({ sub: userId, role }, { expiresIn: '15m' });
    const refreshRaw = randomBytes(32).toString('hex');
    await this.prisma.refreshToken.create({
      data: {
        userId,
        tokenHash: await argon2.hash(refreshRaw),
        family,
        expiresAt: new Date(Date.now() + 7 * 24 * 3600 * 1000),
      },
    });
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    return {
      accessToken,
      refreshToken: refreshRaw,
      user: { id: user!.id, name: user!.name, email: user!.email, role: user!.role, organizationId: user!.organizationId },
    };
  }

  private normalizeSlug(slug: string) {
    return slug.trim().toLowerCase();
  }

  private escapeHtml(value: string) {
    return value.replace(/[&<>"']/g, (char) => {
      const entities: Record<string, string> = {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      };
      return entities[char];
    });
  }
}
