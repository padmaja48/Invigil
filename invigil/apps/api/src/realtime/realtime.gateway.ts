import { WebSocketGateway, WebSocketServer, OnGatewayConnection, OnGatewayInit, SubscribeMessage, ConnectedSocket, MessageBody } from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { Injectable, Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createAdapter } from '@socket.io/redis-adapter';
import { createClient } from 'redis';
import { Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

const STAFF_ROLES = new Set<Role>([
  Role.SUPER_ADMIN,
  Role.TRAINER,
  Role.INVIGILATOR,
  Role.OBSERVER,
  Role.EVALUATOR,
]);

/** Roles allowed to view live candidate webcam feeds. */
const LIVE_MONITOR_ROLES = new Set<Role>([
  Role.SUPER_ADMIN,
  Role.TRAINER,
  Role.INVIGILATOR,
  Role.OBSERVER,
]);

@WebSocketGateway({ cors: { origin: '*' }, namespace: '/realtime' })
@Injectable()
export class RealtimeGateway implements OnGatewayInit, OnGatewayConnection {
  @WebSocketServer() server: Server;
  private readonly log = new Logger(RealtimeGateway.name);

  constructor(
    private jwt: JwtService,
    private prisma: PrismaService,
  ) {}

  async afterInit(server: Server) {
    const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';
    if (process.env.SOCKET_REDIS_ADAPTER === 'false') return;
    try {
      const pubClient = createClient({ url: redisUrl });
      const subClient = pubClient.duplicate();
      await Promise.all([pubClient.connect(), subClient.connect()]);
      server.adapter(createAdapter(pubClient, subClient));
      this.log.log('Socket.IO Redis adapter enabled');
    } catch (e) {
      this.log.warn(`Socket.IO Redis adapter unavailable: ${e instanceof Error ? e.message : e}`);
    }
  }

  handleConnection(client: Socket) {
    const token = client.handshake.auth?.token || client.handshake.query?.token;
    try {
      const payload = this.jwt.verify(String(token)) as { sub: string; role?: Role };
      client.data.userId = payload.sub;
      client.data.role = payload.role;
      client.join(`user:${payload.sub}`);
    } catch {
      client.disconnect();
    }
  }

  @SubscribeMessage('join:session')
  async onJoinSession(@ConnectedSocket() client: Socket, @MessageBody() sessionId: string) {
    const allowed = await this.canAccessSession(client.data.userId, client.data.role, sessionId);
    if (!allowed) return { error: 'Forbidden' };
    client.join(`session:${sessionId}`);
    return { joined: sessionId };
  }

  @SubscribeMessage('live:stream-start')
  async onLiveStreamStart(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { sessionId: string; attemptId: string; candidateName?: string },
  ) {
    if (!(await this.canPublishLive(client.data.userId, body?.attemptId))) return { error: 'Forbidden' };
    client.to(`session:${body.sessionId}`).emit('live:stream-start', {
      attemptId: body.attemptId,
      candidateName: body.candidateName,
    });
    return { ok: true };
  }

  @SubscribeMessage('live:stream-stop')
  async onLiveStreamStop(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { sessionId: string; attemptId: string },
  ) {
    if (!(await this.canStopLive(client.data.userId, body?.attemptId))) return { error: 'Forbidden' };
    client.to(`session:${body.sessionId}`).emit('live:stream-stop', { attemptId: body.attemptId });
    return { ok: true };
  }

  @SubscribeMessage('live:webrtc-watch')
  async onWebRtcWatch(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { attemptId: string; sessionId: string },
  ) {
    if (!this.canWatchLive(client.data.role)) return { error: 'Forbidden' };
    const attempt = await this.prisma.attempt.findUnique({
      where: { id: body.attemptId },
      select: { candidateId: true, sessionId: true },
    });
    if (!attempt || attempt.sessionId !== body.sessionId) return { error: 'Not found' };
    this.emitToUser(attempt.candidateId, 'live:webrtc-watch', {
      attemptId: body.attemptId,
      sessionId: body.sessionId,
      viewerId: client.data.userId,
    });
    return { ok: true };
  }

  @SubscribeMessage('live:webrtc-offer')
  async onWebRtcOffer(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { attemptId: string; sessionId: string; sdp: string; viewerId: string },
  ) {
    if (!(await this.canPublishLive(client.data.userId, body.attemptId))) return { error: 'Forbidden' };
    this.emitToUser(body.viewerId, 'live:webrtc-offer', {
      attemptId: body.attemptId,
      sdp: body.sdp,
      candidateId: client.data.userId,
    });
    return { ok: true };
  }

  @SubscribeMessage('live:webrtc-answer')
  async onWebRtcAnswer(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { attemptId: string; sdp: string; candidateId: string },
  ) {
    if (!this.canWatchLive(client.data.role)) return { error: 'Forbidden' };
    this.emitToUser(body.candidateId, 'live:webrtc-answer', {
      attemptId: body.attemptId,
      sdp: body.sdp,
      viewerId: client.data.userId,
    });
    return { ok: true };
  }

  @SubscribeMessage('live:webrtc-ice')
  async onWebRtcIce(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { attemptId: string; candidate: object; targetUserId: string },
  ) {
    if (!body?.targetUserId || !body?.candidate) return { error: 'Invalid' };
    this.emitToUser(body.targetUserId, 'live:webrtc-ice', {
      attemptId: body.attemptId,
      candidate: body.candidate,
      fromUserId: client.data.userId,
    });
    return { ok: true };
  }

  @SubscribeMessage('live:frame')
  async onLiveFrame(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { sessionId: string; attemptId: string; frame: string },
  ) {
    if (!body?.sessionId || !body?.attemptId || !body?.frame) return { error: 'Invalid payload' };
    if (body.frame.length > 600_000) return { error: 'Frame too large' };
    if (!(await this.canPublishLive(client.data.userId, body.attemptId))) return { error: 'Forbidden' };
    if (!this.allowFrame(body.attemptId)) return { ok: true, throttled: true };

    client.to(`session:${body.sessionId}`).emit('live:frame', {
      attemptId: body.attemptId,
      frame: body.frame,
      at: Date.now(),
    });
    return { ok: true };
  }

  private readonly frameThrottle = new Map<string, number>();

  private allowFrame(attemptId: string) {
    const minMs = Number(process.env.LIVE_FRAME_MIN_MS || 400);
    const now = Date.now();
    const last = this.frameThrottle.get(attemptId) || 0;
    if (now - last < minMs) return false;
    this.frameThrottle.set(attemptId, now);
    return true;
  }

  private canWatchLive(role?: Role) {
    return !!role && LIVE_MONITOR_ROLES.has(role);
  }

  private async canPublishLive(userId: string, attemptId?: string) {
    if (!userId || !attemptId) return false;
    const attempt = await this.prisma.attempt.findFirst({
      where: { id: attemptId, candidateId: userId, status: { in: ['IN_PROGRESS', 'PAUSED'] } },
      select: { id: true },
    });
    return !!attempt;
  }

  private async canStopLive(userId: string, attemptId?: string) {
    if (!userId || !attemptId) return false;
    const attempt = await this.prisma.attempt.findFirst({
      where: { id: attemptId, candidateId: userId },
      select: { id: true },
    });
    return !!attempt;
  }

  @SubscribeMessage('join:attempt')
  async onJoinAttempt(@ConnectedSocket() client: Socket, @MessageBody() attemptId: string) {
    const allowed = await this.canAccessAttempt(client.data.userId, client.data.role, attemptId);
    if (!allowed) return { error: 'Forbidden' };
    client.join(`attempt:${attemptId}`);
    return { joined: attemptId };
  }

  emitToSession(sessionId: string, event: string, data: unknown) {
    this.server?.to(`session:${sessionId}`).emit(event, data);
  }

  emitToAttempt(attemptId: string, event: string, data: unknown) {
    this.server?.to(`attempt:${attemptId}`).emit(event, data);
  }

  emitToUser(userId: string, event: string, data: unknown) {
    this.server?.to(`user:${userId}`).emit(event, data);
  }

  private async canAccessSession(userId: string, role: Role | undefined, sessionId: string) {
    if (!userId || !sessionId) return false;
    const session = await this.prisma.assessmentSession.findUnique({
      where: { id: sessionId },
      select: { organizationId: true },
    });
    if (!session) return false;
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { organizationId: true, role: true },
    });
    if (!user || user.organizationId !== session.organizationId) return false;
    if (role && STAFF_ROLES.has(role)) return true;
    const enrollment = await this.prisma.enrollment.findUnique({
      where: { sessionId_candidateId: { sessionId, candidateId: userId } },
    });
    return !!enrollment;
  }

  private async canAccessAttempt(userId: string, role: Role | undefined, attemptId: string) {
    if (!userId || !attemptId) return false;
    const attempt = await this.prisma.attempt.findUnique({
      where: { id: attemptId },
      select: { candidateId: true, session: { select: { organizationId: true } } },
    });
    if (!attempt) return false;
    if (attempt.candidateId === userId) return true;
    if (role && STAFF_ROLES.has(role)) {
      const staff = await this.prisma.user.findFirst({
        where: { id: userId, organizationId: attempt.session.organizationId, role: { in: [...STAFF_ROLES] } },
      });
      return !!staff;
    }
    return false;
  }
}
