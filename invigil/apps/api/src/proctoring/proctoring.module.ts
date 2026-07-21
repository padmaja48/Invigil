import { Module } from '@nestjs/common';
import { ProctoringController } from './proctoring.controller';
import { ProctoringService } from './proctoring.service';
import { RealtimeModule } from '../realtime/realtime.module';
import { WebhooksModule } from '../webhooks/webhooks.module';

@Module({
  imports: [RealtimeModule, WebhooksModule],
  controllers: [ProctoringController],
  providers: [ProctoringService],
})
export class ProctoringModule {}
