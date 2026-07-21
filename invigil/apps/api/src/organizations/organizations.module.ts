import { Module } from '@nestjs/common';
import { OrganizationsController } from './organizations.controller';
import { SettingsModule } from '../settings/settings.module';

@Module({
  imports: [SettingsModule],
  controllers: [OrganizationsController],
})
export class OrganizationsModule {}
