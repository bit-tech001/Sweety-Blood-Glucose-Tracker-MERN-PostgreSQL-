import { useEffect, useRef } from 'react';
import { getAuthToken } from './api';
import type { Reading } from '../shared/glucose';

export type ClientRealtimeEvent =
  | {
      type: 'reading:created' | 'reading:updated';
      readingId: number;
      readingDate: string;
      reading: Reading;
    }
  | { type: 'reading:deleted'; readingId: number }
  | { type: 'patient:updated'; patientId: number; action: 'created' | 'updated' | 'deleted' }
  | { type: 'patient:assigned' | 'patient:removed'; patientId: number }
  | { type: 'ready'; userId: number };

interface UseRealtimeOptions {
  enabled: boolean;
  onEvent: (event: ClientRealtimeEvent) => void;
  onReconnectSync: () => void;
}

const MIN_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 15000;

/**
 * Maintains an authenticated WebSocket connection to /api/ws with bounded
 * exponential-backoff reconnection and automatic resync after reconnect.
 */
export function useRealtimeSync({
  enabled,
  onEvent,
  onReconnectSync,
}: UseRealtimeOptions): void {
  const onEventRef = useRef(onEvent);
  const onReconnectRef = useRef(onReconnectSync);

  onEventRef.current = onEvent;
  onReconnectRef.current = onReconnectSync;

  useEffect(() => {
    if (!enabled) return;

    let disposed = false;
    let ws: WebSocket | null = null;
    let retryTimer: number | null = null;
    let backoff = MIN_BACKOFF_MS;
    let hasConnectedOnce = false;

    const connect = () => {
      if (disposed) return;

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${protocol}//${window.location.host}/api/ws`;

      try {
        ws = new WebSocket(url);
      } catch {
        scheduleReconnect();
        return;
      }

      ws.onopen = () => {
        backoff = MIN_BACKOFF_MS;
        const token = getAuthToken();
        if (token && ws?.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'auth', token }));
        }
        if (hasConnectedOnce) {
          onReconnectRef.current();
        }
        hasConnectedOnce = true;
      };

      ws.onmessage = (msg) => {
        try {
          const event = JSON.parse(String(msg.data)) as ClientRealtimeEvent;
          if (!event || typeof event.type !== 'string' || event.type === 'ready') {
            return;
          }
          onEventRef.current(event);
        } catch {
          // Ignore malformed payloads
        }
      };

      ws.onclose = (ev) => {
        ws = null;
        if (disposed) return;
        // Stop retrying if server explicitly rejected authentication
        if (ev.code === 4001) return;
        scheduleReconnect();
      };

      ws.onerror = () => {
        // onclose handles retry
      };
    };

    const scheduleReconnect = () => {
      if (disposed || retryTimer !== null) return;
      retryTimer = window.setTimeout(() => {
        retryTimer = null;
        connect();
      }, backoff);
      backoff = Math.min(backoff * 2, MAX_BACKOFF_MS);
    };

    connect();

    return () => {
      disposed = true;
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
        retryTimer = null;
      }
      if (ws) {
        ws.close();
        ws = null;
      }
    };
  }, [enabled]);
}
