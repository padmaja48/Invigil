import { Module } from '@nestjs/common';
import { SessionsController } from './sessions.controller';
import { WaitingRoomController } from './waiting-room.controller';
import { SessionsService } from './sessions.service';
import { WaitingRoomService } from './waiting-room.service';
import { RealtimeModule } from '../realtime/realtime.module';

@Module({
  imports: [RealtimeModule],
  controllers: [SessionsController, WaitingRoomController],
  providers: [SessionsService, WaitingRoomService],
  exports: [SessionsService, WaitingRoomService],
})
export class SessionsModule {}
