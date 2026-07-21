import { Global, Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { JwtModule } from '@nestjs/jwt';
import { JudgeModule } from '../judge/judge.module';
import { RealtimeModule } from '../realtime/realtime.module';
import {
  EMAIL_QUEUE,
  GRADING_QUEUE,
  INVITE_QUEUE,
  PROCTOR_ANALYZE_QUEUE,
  SEARCH_INDEX_QUEUE,
  WEBHOOK_QUEUE,
} from './queue.constants';
import { EmailProcessor } from './email.processor';
import { SearchIndexProcessor, SearchIndexQueueService } from './search-index.processor';
import { ProctorAnalyzeProcessor, ProctorAnalyzeQueueService } from './proctor-analyze.processor';
import { GradingProcessor, GradingQueueService } from './grading.processor';
import { EmailQueueService } from './email-queue.service';
import { InviteProcessor, InviteQueueService } from './invite.processor';
import { InviteJobService } from './invite-job.service';
import { WebhookProcessor, WebhookQueueService } from './webhook.processor';

@Global()
@Module({
  imports: [
    BullModule.registerQueue(
      { name: EMAIL_QUEUE },
      { name: SEARCH_INDEX_QUEUE },
      { name: PROCTOR_ANALYZE_QUEUE },
      { name: GRADING_QUEUE },
      { name: INVITE_QUEUE },
      { name: WEBHOOK_QUEUE },
    ),
    JwtModule.register({ secret: process.env.JWT_SECRET || 'dev-secret' }),
    JudgeModule,
    RealtimeModule,
  ],
  providers: [
    EmailQueueService,
    EmailProcessor,
    SearchIndexQueueService,
    SearchIndexProcessor,
    ProctorAnalyzeQueueService,
    ProctorAnalyzeProcessor,
    GradingQueueService,
    GradingProcessor,
    InviteJobService,
    InviteQueueService,
    InviteProcessor,
    WebhookQueueService,
    WebhookProcessor,
  ],
  exports: [
    EmailQueueService,
    SearchIndexQueueService,
    ProctorAnalyzeQueueService,
    GradingQueueService,
    InviteJobService,
    InviteQueueService,
    WebhookQueueService,
  ],
})
export class QueuesModule {}
