import type { Server as HttpServer, IncomingMessage } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import type { Reading } from '../shared/glucose.ts';
import { COOKIE_NAME, parseCookies, verifyAuthToken } from './auth.ts';
import { db } from './db.ts';

export type RealtimeEvent =
  | {
      type: 'reading:created' | 'reading:updated';
      readingId: number;
      readingDate: string;
      reading: Reading;
    }
  | {
      type: 'reading:deleted';
      readingId: number;
    }
  | {
      type: 'patient:updated';
      patientId: number;
      action: 'created' | 'updated' | 'deleted';
    }
  | {
      type: 'patient:assigned' | 'patient:removed';
      patientId: number;
    }
  | {
      type: 'ready';
      userId: number;
    };

interface AuthedSocket extends WebSocket {
  userId?: number;
  isAlive?: boolean;
}

const HEARTBEAT_MS = 25_000;

class RealtimeHub {
  private wss: WebSocketServer | null = null;
  private rooms = new Map<number, Set<AuthedSocket>>();
  private heartbeatTimer: NodeJS.Timeout | null = null;

  attach(server: HttpServer): void {
    if (this.wss) return;

    this.wss = new WebSocketServer({ server, path: '/api/ws' });

    this.wss.on('connection', (rawSocket: WebSocket, req: IncomingMessage) => {
      const ws = rawSocket as AuthedSocket;
      ws.isAlive = true;

      ws.on('pong', () => {
        ws.isAlive = true;
      });

      // Attempt automatic cookie auth on HTTP->WS upgrade
      const cookies = parseCookies(req.headers.cookie);
      const cookieToken = cookies[COOKIE_NAME];
      if (cookieToken) {
        const payload = verifyAuthToken(cookieToken);
        if (payload) {
          this.joinRoom(payload.sub, ws);
        }
      }

      // Allow Bearer-only clients to authenticate via initial message (no tokens in URL)
      ws.on('message', (data) => {
        if (ws.userId) return;
        try {
          const parsed = JSON.parse(String(data)) as { type?: string; token?: string };
          if (parsed?.type === 'auth' && typeof parsed.token === 'string') {
            const payload = verifyAuthToken(parsed.token);
            if (!payload) {
              ws.close(4001, 'Unauthorized');
              return;
            }
            this.joinRoom(payload.sub, ws);
          }
        } catch {
          // Ignore malformed messages
        }
      });

      // Disconnect unauthenticated sockets after 5 seconds
      const authTimeout = setTimeout(() => {
        if (!ws.userId && ws.readyState === WebSocket.OPEN) {
          ws.close(4001, 'Authentication required');
        }
      }, 5000);

      ws.on('close', () => {
        clearTimeout(authTimeout);
        this.leaveRoom(ws);
      });

      ws.on('error', () => {
        clearTimeout(authTimeout);
        this.leaveRoom(ws);
      });
    });

    this.heartbeatTimer = setInterval(() => {
      if (!this.wss) return;
      for (const client of this.wss.clients) {
        const ws = client as AuthedSocket;
        if (ws.isAlive === false) {
          this.leaveRoom(ws);
          ws.terminate();
          continue;
        }
        ws.isAlive = false;
        ws.ping();
      }
    }, HEARTBEAT_MS);

    this.wss.on('close', () => {
      if (this.heartbeatTimer) {
        clearInterval(this.heartbeatTimer);
        this.heartbeatTimer = null;
      }
    });
  }

  private joinRoom(userId: number, ws: AuthedSocket): void {
    if (ws.userId === userId) return;
    this.leaveRoom(ws);
    ws.userId = userId;
    let sockets = this.rooms.get(userId);
    if (!sockets) {
      sockets = new Set();
      this.rooms.set(userId, sockets);
    }
    sockets.add(ws);
    this.send(ws, { type: 'ready', userId });
  }

  private leaveRoom(ws: AuthedSocket): void {
    if (!ws.userId) return;
    const sockets = this.rooms.get(ws.userId);
    if (sockets) {
      sockets.delete(ws);
      if (sockets.size === 0) {
        this.rooms.delete(ws.userId);
      }
    }
    ws.userId = undefined;
  }

  private send(ws: AuthedSocket, event: RealtimeEvent): void {
    if (ws.readyState !== WebSocket.OPEN) return;
    try {
      ws.send(JSON.stringify(event));
    } catch {
      // Ignore transient write failures
    }
  }

  emitToUser(userId: number, event: RealtimeEvent): void {
    const sockets = this.rooms.get(userId);
    if (!sockets || sockets.size === 0) return;
    for (const ws of sockets) {
      this.send(ws, event);
    }
  }

  async emitReadingChange(
    patientId: number,
    action: 'created' | 'updated' | 'deleted',
    readingId: number,
    reading?: Reading
  ): Promise<void> {
    if (action === 'deleted') {
      this.emitToUser(patientId, { type: 'reading:deleted', readingId });
    } else if (reading) {
      this.emitToUser(patientId, {
        type: action === 'created' ? 'reading:created' : 'reading:updated',
        readingId,
        readingDate: reading.readingDate,
        reading,
      });
    }

    // Notify any assigned doctors who currently have open sessions
    try {
      const doctorRows = await db.query<{ doctor_id: number }>(
        'SELECT doctor_id FROM doctor_patients WHERE patient_id = $1',
        [patientId]
      );
      for (const row of doctorRows) {
        this.emitToUser(Number(row.doctor_id), {
          type: 'patient:updated',
          patientId,
          action,
        });
      }
    } catch {
      // Non-fatal: DB write already succeeded
    }
  }

  emitPatientAssignmentChange(
    doctorId: number,
    type: 'patient:assigned' | 'patient:removed',
    patientId: number
  ): void {
    this.emitToUser(doctorId, { type, patientId });
  }

  close(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.wss) {
      this.wss.close();
      this.wss = null;
    }
    this.rooms.clear();
  }
}

export const realtimeHub = new RealtimeHub();
