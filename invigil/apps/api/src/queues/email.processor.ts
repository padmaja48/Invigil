import { Injectable, Logger } from '@nestjs/common';
import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import * as nodemailer from 'nodemailer';
import { EmailMessage, EmailService } from '../auth/email.service';
import { EMAIL_QUEUE } from './queue.constants';

@Injectable()
export class SmtpEmailService implements EmailService {
  private readonly logger = new Logger(SmtpEmailService.name);
  private transporter: nodemailer.Transporter | null = null;

  constructor() {
    const host = process.env.SMTP_HOST;
    if (!host) return;
    this.transporter = nodemailer.createTransport({
      host,
      port: Number(process.env.SMTP_PORT || 587),
      secure: process.env.SMTP_SECURE === 'true',
      auth: process.env.SMTP_USER
        ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS || '' }
        : undefined,
    });
  }

  async send(message: EmailMessage): Promise<void> {
    if (!this.transporter) {
      this.logger.log(`[email:fallback] to=${message.to} subject="${message.subject}"`);
      this.logger.log(message.text || message.html);
      return;
    }
    await this.transporter.sendMail({
      from: process.env.SMTP_FROM || 'Invigil <noreply@invigil.dev>',
      to: message.to,
      subject: message.subject,
      html: message.html,
      text: message.text,
    });
    this.logger.log(`Email sent to ${message.to}: ${message.subject}`);
  }
}

export type EmailJobPayload = EmailMessage;

@Processor(EMAIL_QUEUE)
export class EmailProcessor extends WorkerHost {
  private readonly smtp = new SmtpEmailService();

  async process(job: Job<EmailJobPayload>) {
    await this.smtp.send(job.data);
    return { sent: true };
  }
}
