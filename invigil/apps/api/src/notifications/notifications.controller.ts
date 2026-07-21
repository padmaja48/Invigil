import { Body, Controller, Get, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { NotificationsService } from './notifications.service';

@ApiTags('notifications')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'))
@Controller('notifications')
export class NotificationsController {
  constructor(private svc: NotificationsService) {}

  @Get()
  list(@Req() req: { user: { id: string } }) {
    return this.svc.list(req.user.id);
  }

  @Get('preferences')
  preferences(@Req() req: { user: { id: string } }) {
    return this.svc.preferences(req.user.id);
  }

  @Patch('preferences')
  updatePreferences(
    @Req() req: { user: { id: string } },
    @Body() body: { preferences: { category: string; email?: boolean; inApp?: boolean }[] },
  ) {
    return this.svc.updatePreferences(req.user.id, body.preferences || []);
  }

  @Get('unread-count')
  unread(@Req() req: { user: { id: string } }) {
    return this.svc.unreadCount(req.user.id).then((count) => ({ count }));
  }

  @Patch(':id/read')
  markRead(@Param('id') id: string, @Req() req: { user: { id: string } }) {
    return this.svc.markRead(id, req.user.id);
  }

  @Post('read-all')
  markAllRead(@Req() req: { user: { id: string } }) {
    return this.svc.markAllRead(req.user.id);
  }
}
