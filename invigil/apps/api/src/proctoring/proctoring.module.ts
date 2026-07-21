import { Module, forwardRef } from '@nestjs/common';
import { ProctoringController } from './proctoring.controller';
import { ProctoringService } from './proctoring.service';
import { RealtimeModule } from '../realtime/realtime.module';
import { WebhooksModule } from '../webhooks/webhooks.module';
import { StorageModule } from '../storage/storage.module';
import { AttemptsModule } from '../attempts/attempts.module';

@Module({
  imports: [RealtimeModule, WebhooksModule, StorageModule, forwardRef(() => AttemptsModule)],
  controllers: [ProctoringController],
  providers: [ProctoringService],
  exports: [ProctoringService],
})
export class ProctoringModule {}
