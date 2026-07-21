import { Module } from '@nestjs/common';
import { SettingsController } from './settings.controller';
import { SettingsService } from './settings.service';
import { WebhooksModule } from '../webhooks/webhooks.module';

@Module({
  imports: [WebhooksModule],
  controllers: [SettingsController],
  providers: [SettingsService],
  exports: [SettingsService, WebhooksModule],
})
export class SettingsModule {}
