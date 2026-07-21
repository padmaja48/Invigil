import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { BullModule } from '@nestjs/bullmq';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { OrganizationsModule } from './organizations/organizations.module';
import { AssessmentsModule } from './assessments/assessments.module';
import { SessionsModule } from './sessions/sessions.module';
import { AttemptsModule } from './attempts/attempts.module';
import { ProctoringModule } from './proctoring/proctoring.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { JudgeModule } from './judge/judge.module';
import { GradingModule } from './grading/grading.module';
import { NotificationsModule } from './notifications/notifications.module';
import { CertificatesModule } from './certificates/certificates.module';
import { SettingsModule } from './settings/settings.module';
import { BatchesModule } from './batches/batches.module';
import { WebhooksModule } from './webhooks/webhooks.module';
import { RealtimeModule } from './realtime/realtime.module';
import { IdentityModule } from './identity/identity.module';
import { HealthController } from './health.controller';
import { RedisCacheModule } from './redis-cache/redis-cache.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ThrottlerModule.forRoot([{ ttl: 60000, limit: 200 }]),
    BullModule.forRoot({
      connection: { url: process.env.REDIS_URL || 'redis://localhost:6379' },
    }),
    PrismaModule,
    RedisCacheModule,
    AuthModule,
    UsersModule,
    OrganizationsModule,
    AssessmentsModule,
    SessionsModule,
    AttemptsModule,
    JudgeModule,
    ProctoringModule,
    AnalyticsModule,
    GradingModule,
    NotificationsModule,
    CertificatesModule,
    SettingsModule,
    BatchesModule,
    WebhooksModule,
    RealtimeModule,
    IdentityModule,
  ],
  controllers: [HealthController],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
