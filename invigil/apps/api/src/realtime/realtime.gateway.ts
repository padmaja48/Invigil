import { WebSocketGateway, WebSocketServer, OnGatewayConnection, SubscribeMessage, ConnectedSocket, MessageBody } from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';

@WebSocketGateway({ cors: { origin: '*' }, namespace: '/realtime' })
@Injectable()
export class RealtimeGateway implements OnGatewayConnection {
  @WebSocketServer() server: Server;

  constructor(private jwt: JwtService) {}

  handleConnection(client: Socket) {
    const token = client.handshake.auth?.token || client.handshake.query?.token;
    try {
      const payload = this.jwt.verify(String(token));
      client.data.userId = payload.sub;
      client.join(`user:${payload.sub}`);
    } catch {
      client.disconnect();
    }
  }

  @SubscribeMessage('join:session')
  onJoinSession(@ConnectedSocket() client: Socket, @MessageBody() sessionId: string) {
    client.join(`session:${sessionId}`);
  }

  @SubscribeMessage('join:attempt')
  onJoinAttempt(@ConnectedSocket() client: Socket, @MessageBody() attemptId: string) {
    client.join(`attempt:${attemptId}`);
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
}
