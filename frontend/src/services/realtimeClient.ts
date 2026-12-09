// frontend/src/services/realtimeClient.ts
import { normalizeApiBaseUrl, SESSION_EXPIRED_EVENT } from './api';

export type RealtimeConnectionState =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'fallback'
  | 'unauthorized';

export type RealtimeEventName =
  | 'pharmacy_application.submitted'
  | 'pharmacy_application.updated'
  | 'pharmacy_application.withdrawn'
  | 'pharmacy_application.status_changed'
  | 'reservation.created'
  | 'reservation.updated'
  | 'inventory.updated'
  | 'pharmacy.status_changed'
  | 'pharmacy.updated'
  | 'stock_report.created'
  | 'stock_report.updated'
  | 'medicine.updated'
  | 'settings.updated'
  | 'audit.created'
  | 'privacy_request.created'
  | 'privacy_request.updated'
  | 'restock_alert.triggered'
  | 'restock_alert.updated'
  | 'review.updated'
  | 'saved_medicine.updated'
  | 'search_history.updated'
  | 'user_profile.updated';

export interface RealtimeEventEnvelope<
  T extends Record<string, unknown> = Record<string, unknown>
> {
  id: string;
  event: RealtimeEventName;
  topic: string;
  resourceId: string;
  resourceType: string;
  timestamp: string;
  data: T;
}

export interface ParsedSseFrame {
  id?: string;
  event?: string;
  data?: string;
}

const MAX_SEEN_EVENT_IDS = 500;
const BASE_RETRY_DELAY_MS = 1000;
const MAX_RETRY_DELAY_MS = 15000;

/**
 * Stateful incremental SSE frame parser supporting chunked streams and multi-line data.
 */
export function createSseFrameParser(onFrame: (frame: ParsedSseFrame) => void) {
  let buffer = '';
  let currentId: string | undefined;
  let currentEvent: string | undefined;
  let dataLines: string[] = [];

  const flushFrame = () => {
    if (currentId !== undefined || currentEvent !== undefined || dataLines.length > 0) {
      onFrame({
        id: currentId,
        event: currentEvent,
        data: dataLines.length > 0 ? dataLines.join('\n') : undefined,
      });
    }
    currentId = undefined;
    currentEvent = undefined;
    dataLines = [];
  };

  return {
    feed(chunk: string) {
      buffer += chunk.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
      let newlineIdx = buffer.indexOf('\n');
      while (newlineIdx !== -1) {
        const line = buffer.slice(0, newlineIdx);
        buffer = buffer.slice(newlineIdx + 1);

        if (line === '') {
          flushFrame();
        } else if (line.startsWith(':')) {
          // SSE heartbeat/comment line — ignore
        } else {
          const colonIdx = line.indexOf(':');
          const field = colonIdx === -1 ? line : line.slice(0, colonIdx);
          const rawValue = colonIdx === -1 ? '' : line.slice(colonIdx + 1);
          const value = rawValue.startsWith(' ') ? rawValue.slice(1) : rawValue;

          if (field === 'id') {
            currentId = value;
          } else if (field === 'event') {
            currentEvent = value;
          } else if (field === 'data') {
            dataLines.push(value);
          }
        }

        newlineIdx = buffer.indexOf('\n');
      }
    },
    reset() {
      buffer = '';
      currentId = undefined;
      currentEvent = undefined;
      dataLines = [];
    },
  };
}

export interface EventDeduplicator {
  hasSeen(eventId: string): boolean;
  markSeen(eventId: string): boolean;
  clear(): void;
  size(): number;
}

export function createEventDeduplicator(maxSize = MAX_SEEN_EVENT_IDS): EventDeduplicator {
  const seenSet = new Set<string>();
  const order: string[] = [];

  return {
    hasSeen(eventId: string): boolean {
      return seenSet.has(eventId);
    },
    markSeen(eventId: string): boolean {
      if (!eventId) return true;
      if (seenSet.has(eventId)) return false;
      seenSet.add(eventId);
      order.push(eventId);
      while (order.length > maxSize) {
        const oldest = order.shift();
        if (oldest) seenSet.delete(oldest);
      }
      return true;
    },
    clear() {
      seenSet.clear();
      order.length = 0;
    },
    size() {
      return seenSet.size;
    },
  };
}

export function computeReconnectDelayMs(attempt: number, jitterFactor = Math.random()): number {
  const exp = Math.min(MAX_RETRY_DELAY_MS, BASE_RETRY_DELAY_MS * Math.pow(2, Math.max(0, attempt)));
  const jitter = Math.round(exp * 0.2 * jitterFactor);
  return Math.min(MAX_RETRY_DELAY_MS, exp + jitter);
}

export interface RealtimeClientOptions {
  getToken: () => string | null;
  publicStream?: boolean;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  onStateChange?: (state: RealtimeConnectionState) => void;
  onEvent?: (envelope: RealtimeEventEnvelope) => void;
  onReconnect?: (info: { replayTruncated: boolean }) => void;
  onUnauthorized?: () => void;
  maxConsecutiveFailuresBeforeFallback?: number;
}

export class RealtimeStreamClient {
  private readonly getToken: () => string | null;
  private readonly publicStream: boolean;
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly onStateChange?: (state: RealtimeConnectionState) => void;
  private readonly onEvent?: (envelope: RealtimeEventEnvelope) => void;
  private readonly onReconnect?: (info: { replayTruncated: boolean }) => void;
  private readonly onUnauthorized?: () => void;
  private readonly maxFailuresBeforeFallback: number;

  private readonly deduplicator = createEventDeduplicator();
  private state: RealtimeConnectionState = 'idle';
  private abortController: AbortController | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private stopped = true;
  private lastEventId: string | null = null;
  private hasConnectedOnce = false;
  private reconnectNeededOnNextConnect = false;
  private consecutiveFailures = 0;

  constructor(options: RealtimeClientOptions) {
    this.getToken = options.getToken;
    this.publicStream = Boolean(options.publicStream);
    this.baseUrl = normalizeApiBaseUrl(options.baseUrl);
    this.fetchImpl = options.fetchImpl || ((...args) => fetch(...args));
    this.onStateChange = options.onStateChange;
    this.onEvent = options.onEvent;
    this.onReconnect = options.onReconnect;
    this.onUnauthorized = options.onUnauthorized;
    this.maxFailuresBeforeFallback = options.maxConsecutiveFailuresBeforeFallback ?? 2;
  }

  public getState(): RealtimeConnectionState {
    return this.state;
  }

  public getLastEventId(): string | null {
    return this.lastEventId;
  }

  private setState(next: RealtimeConnectionState): void {
    if (this.state === next) return;
    this.state = next;
    this.onStateChange?.(next);
  }

  public start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.consecutiveFailures = 0;
    void this.connect();
  }

  public stop(): void {
    this.stopped = true;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
    this.hasConnectedOnce = false;
    this.reconnectNeededOnNextConnect = false;
    this.consecutiveFailures = 0;
    this.lastEventId = null;
    this.deduplicator.clear();
    this.setState('idle');
  }

  public triggerImmediateReconnect(): void {
    if (this.stopped) return;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.state === 'reconnecting' || this.state === 'fallback') {
      this.consecutiveFailures = 0;
      void this.connect();
    }
  }

  private scheduleReconnect(): void {
    if (this.stopped) return;
    if (this.reconnectTimer !== null) return;

    this.consecutiveFailures += 1;
    if (this.hasConnectedOnce) {
      this.reconnectNeededOnNextConnect = true;
    }

    if (this.consecutiveFailures >= this.maxFailuresBeforeFallback) {
      this.setState('fallback');
    } else {
      this.setState('reconnecting');
    }

    const delayMs = computeReconnectDelayMs(this.consecutiveFailures - 1);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.stopped) {
        void this.connect();
      }
    }, delayMs);
  }

  private handleFrame(frame: ParsedSseFrame): void {
    if (!frame.data) return;

    if (frame.event === 'connected') {
      let replayTruncated = false;
      try {
        const meta = JSON.parse(frame.data) as { replayTruncated?: boolean };
        replayTruncated = Boolean(meta?.replayTruncated);
      } catch {
        // ignore parse issue on connected metadata
      }
      const wasReconnect = this.reconnectNeededOnNextConnect;
      this.hasConnectedOnce = true;
      this.reconnectNeededOnNextConnect = false;
      this.consecutiveFailures = 0;
      this.setState('connected');
      if (wasReconnect || replayTruncated) {
        this.onReconnect?.({ replayTruncated });
      }
      return;
    }

    try {
      const parsed = JSON.parse(frame.data) as RealtimeEventEnvelope;
      if (!parsed || typeof parsed !== 'object' || !parsed.event) return;
      const eventId = parsed.id || frame.id || '';
      if (eventId) {
        this.lastEventId = eventId;
        if (!this.deduplicator.markSeen(eventId)) {
          return;
        }
      }
      this.onEvent?.(parsed);
    } catch {
      // Ignore malformed SSE JSON frames safely
    }
  }

  private async connect(): Promise<void> {
    if (this.stopped) return;

    const token = this.getToken();
    if (!this.publicStream && !token) {
      this.setState('unauthorized');
      this.stopped = true;
      return;
    }

    if (this.abortController) {
      this.abortController.abort();
    }
    const controller = new AbortController();
    this.abortController = controller;

    if (this.state === 'idle') {
      this.setState('connecting');
    }

    const headers: Record<string, string> = {
      Accept: 'text/event-stream',
    };
    if (!this.publicStream && token) {
      headers.Authorization = `Bearer ${token}`;
    }
    if (this.lastEventId) {
      headers['Last-Event-ID'] = this.lastEventId;
    }

    const streamUrl = this.publicStream
      ? `${this.baseUrl}/realtime/public-stream`
      : `${this.baseUrl}/realtime/stream`;

    try {
      const response = await this.fetchImpl(streamUrl, {
        method: 'GET',
        headers,
        cache: 'no-store',
        signal: controller.signal,
      });

      if (this.stopped || controller.signal.aborted) {
        return;
      }

      if (response.status === 401) {
        if (this.publicStream) {
          this.scheduleReconnect();
          return;
        }
        this.setState('unauthorized');
        this.stopped = true;
        if (typeof localStorage !== 'undefined') {
          localStorage.removeItem('token');
          localStorage.removeItem('user');
        }
        if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
          window.dispatchEvent(new CustomEvent(SESSION_EXPIRED_EVENT, { detail: {} }));
        }
        this.onUnauthorized?.();
        return;
      }

      if (response.status === 403) {
        if (this.publicStream) {
          this.scheduleReconnect();
          return;
        }
        this.setState('unauthorized');
        this.stopped = true;
        this.onUnauthorized?.();
        return;
      }

      if (!response.ok || !response.body) {
        this.scheduleReconnect();
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8');
      const parser = createSseFrameParser((frame) => this.handleFrame(frame));

      while (!this.stopped && !controller.signal.aborted) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) {
          parser.feed(decoder.decode(value, { stream: true }));
        }
      }

      if (!this.stopped && !controller.signal.aborted) {
        this.scheduleReconnect();
      }
    } catch {
      if (!this.stopped && !controller.signal.aborted) {
        this.scheduleReconnect();
      }
    }
  }
}
