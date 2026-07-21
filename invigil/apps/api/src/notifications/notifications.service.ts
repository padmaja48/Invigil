import { Inject, Injectable, Logger } from '@nestjs/common';
import { EMAIL_SERVICE, EmailService } from '../auth/email.service';
import { PrismaService } from '../prisma/prisma.service';

export const NOTIFICATION_CATEGORIES = [
  { category: 'exam', label: 'Exam updates', description: 'Scheduled sessions, enrollment, and exam status changes.' },
  { category: 'results', label: 'Results', description: 'Published scores, certificates, and grading outcomes.' },
  { category: 'appeals', label: 'Appeals', description: 'Appeal submission and decision updates.' },
  { category: 'grading', label: 'Grading', description: 'Evaluator task assignments and grading reminders.' },
  { category: 'proctoring', label: 'Proctoring', description: 'Integrity alerts and invigilation interventions.' },
  { category: 'system', label: 'System', description: 'Account and workspace operational notices.' },
] as const;

const CATEGORY_BY_TYPE: Record<string, string> = {
  session_scheduled: 'exam',
  enrollment: 'exam',
  exam_submitted: 'exam',
  result_published: 'results',
  certificate_issued: 'results',
  appeal_submitted: 'appeals',
  appeal_approved: 'appeals',
  appeal_rejected: 'appeals',
  grading_task: 'grading',
  proctoring_event: 'proctoring',
  proctoring_action: 'proctoring',
  system: 'system',
};

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private prisma: PrismaService,
    @Inject(EMAIL_SERVICE) private email: EmailService,
  ) {}

  list(userId: string) {
    return this.prisma.notification.findMany({
      where: { userId },
      orderBy: { sentAt: 'desc' },
      take: 50,
    });
  }

  unreadCount(userId: string) {
    return this.prisma.notification.count({ where: { userId, read: false } });
  }

  async preferences(userId: string) {
    const existing = await this.prisma.notificationPreference.findMany({ where: { userId } });
    return NOTIFICATION_CATEGORIES.map((category) => {
      const saved = existing.find((pref) => pref.category === category.category);
      return {
        ...category,
        email: saved?.email ?? true,
        inApp: saved?.inApp ?? true,
      };
    });
  }

  async updatePreferences(userId: string, preferences: { category: string; email?: boolean; inApp?: boolean }[]) {
    const allowed = new Set<string>(NOTIFICATION_CATEGORIES.map((pref) => pref.category));
    for (const pref of preferences) {
      if (!allowed.has(pref.category)) continue;
      await this.prisma.notificationPreference.upsert({
        where: { userId_category: { userId, category: pref.category } },
        create: {
          userId,
          category: pref.category,
          email: pref.email ?? true,
          inApp: pref.inApp ?? true,
        },
        update: {
          ...(pref.email !== undefined ? { email: pref.email } : {}),
          ...(pref.inApp !== undefined ? { inApp: pref.inApp } : {}),
        },
      });
    }
    return this.preferences(userId);
  }

  async markRead(id: string, userId: string) {
    await this.prisma.notification.updateMany({ where: { id, userId }, data: { read: true } });
    return { ok: true };
  }

  async markAllRead(userId: string) {
    await this.prisma.notification.updateMany({ where: { userId, read: false }, data: { read: true } });
    return { ok: true };
  }

  async notify(userId: string, type: string, message: string, meta?: object) {
    const [user, preference] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: userId }, select: { email: true, name: true } }),
      this.preferenceFor(userId, this.categoryFor(type)),
    ]);

    const notification = preference.inApp
      ? await this.prisma.notification.create({
          data: { userId, type, message, meta: meta as object, channel: 'in_app' },
        })
      : null;

    if (preference.email && user?.email) {
      await this.sendEmail(user.email, user.name, type, message, meta).catch((e) => {
        this.logger.warn(`Failed to send notification email to ${user.email}: ${e instanceof Error ? e.message : String(e)}`);
      });
    }

    return notification ?? { skipped: true, channel: 'in_app' };
  }

  private categoryFor(type: string) {
    return CATEGORY_BY_TYPE[type] || 'system';
  }

  private async preferenceFor(userId: string, category: string) {
    const saved = await this.prisma.notificationPreference.findUnique({
      where: { userId_category: { userId, category } },
    });
    return {
      email: saved?.email ?? true,
      inApp: saved?.inApp ?? true,
    };
  }

  private async sendEmail(to: string, name: string, type: string, message: string, meta?: object) {
    const appUrl = (process.env.APP_URL || process.env.CORS_ORIGIN?.split(',')[0] || 'http://localhost:3000').trim();
    const dashboardUrl = `${appUrl.replace(/\/$/, '')}/dashboard/notifications`;
    const label = type.replace(/_/g, ' ');
    await this.email.send({
      to,
      subject: `Invigil notification: ${label}`,
      text: [
        `Hi ${name},`,
        '',
        message,
        '',
        `View notifications: ${dashboardUrl}`,
        meta ? `\nContext: ${JSON.stringify(meta)}` : '',
      ].filter(Boolean).join('\n'),
      html: [
        `<p>Hi ${this.escapeHtml(name)},</p>`,
        `<p>${this.escapeHtml(message)}</p>`,
        `<p><a href="${this.escapeHtml(dashboardUrl)}">View notifications</a></p>`,
      ].join(''),
    });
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
