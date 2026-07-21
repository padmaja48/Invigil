import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

/** Per-user throttling in exam halls sharing one public IP. */
@Injectable()
export class UserAwareThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: Record<string, unknown>): Promise<string> {
    const user = req.user as { id?: string } | undefined;
    const ip = String(req.ip || (req.headers as Record<string, string>)?.['x-forwarded-for'] || 'unknown');
    return user?.id ? `user:${user.id}` : `ip:${ip}`;
  }
}
