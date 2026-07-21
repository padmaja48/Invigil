import { Injectable, Logger } from '@nestjs/common';

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text?: string;
}

export interface EmailService {
  send(message: EmailMessage): Promise<void>;
}

export const EMAIL_SERVICE = Symbol('EMAIL_SERVICE');

@Injectable()
export class StubEmailService implements EmailService {
  private readonly logger = new Logger(StubEmailService.name);

  async send(message: EmailMessage): Promise<void> {
    this.logger.log(`[email:stub] to=${message.to} subject="${message.subject}"`);
    this.logger.log(message.text || message.html);
  }
}
