import type { Log } from "@calmlens/live-chat";

/** The parts of a WebSocket EventSub uses, so tests can pass their own. */
export interface Socket {
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code: number; reason: string }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  close(code?: number, reason?: string): void;
}

interface Frame {
  metadata: {
    message_id: string;
    message_type: string;
    subscription_type?: string;
  };
  payload: {
    session?: {
      id: string;
      keepalive_timeout_seconds: number | null;
      reconnect_url: string | null;
    };
    subscription?: { type: string; status: string; condition: Record<string, string> };
    event?: unknown;
  };
}

export interface EventSubOptions {
  url: string;
  /** Subscribes on a new session. Twitch closes a session with no subscription after 10 s. */
  subscribe: (sessionId: string) => Promise<void>;
  onEvent: (type: string, event: unknown) => void;
  log: Log;
  createSocket?: (url: string) => Socket;
  /** Extra time allowed past Twitch's keepalive interval before the session counts as lost. */
  keepaliveMarginMs?: number;
  /** The first wait before reconnecting after a lost connection; it doubles up to 30 s. */
  reconnectDelayMs?: number;
}

/**
 * A Twitch EventSub WebSocket session that keeps itself connected: it follows Twitch's reconnect
 * messages (keeping its subscriptions), and starts a new session, subscribing again, when the
 * connection drops or its keepalives stop.
 */
export class EventSub {
  readonly #options: EventSubOptions;
  readonly #createSocket: (url: string) => Socket;
  #current: Socket | null = null;
  #keepaliveTimer: ReturnType<typeof setTimeout> | null = null;
  #keepaliveMs = 0;
  #reconnectDelay: number;
  #stopped = false;
  /** Notification IDs seen recently: Twitch may send one twice. */
  readonly #seen = new Set<string>();

  constructor(options: EventSubOptions) {
    this.#options = options;
    this.#createSocket = options.createSocket ?? ((url) => new WebSocket(url) as unknown as Socket);
    this.#reconnectDelay = options.reconnectDelayMs ?? 1000;
  }

  start(): void {
    this.#stopped = false;
    this.#connect(this.#options.url, null);
  }

  stop(): void {
    this.#stopped = true;
    this.#clearKeepalive();
    this.#current?.close(1000, "stopping");
    this.#current = null;
  }

  /**
   * Opens a socket. `replacing` is the socket a reconnect message asked to move from: it stays
   * open until the new one is welcomed, and the subscriptions move with the session.
   */
  #connect(url: string, replacing: Socket | null): void {
    const socket = this.#createSocket(url);
    if (!replacing) {
      this.#current = socket;
      // Until its welcome, the keepalive timer limits how long the connection may take.
      this.#resetKeepalive();
    }
    socket.onmessage = (event) => this.#receive(socket, replacing, event.data);
    socket.onerror = () => {};
    socket.onclose = (event) => {
      if (socket !== this.#current || this.#stopped) return;
      this.#current = null;
      this.#clearKeepalive();
      this.#options.log.warn("Twitch EventSub disconnected", {
        code: event.code,
        reason: event.reason,
      });
      this.#scheduleFresh();
    };
  }

  #receive(socket: Socket, replacing: Socket | null, data: unknown): void {
    let frame: Frame;
    try {
      frame = JSON.parse(String(data)) as Frame;
    } catch {
      return;
    }
    if (
      socket !== this.#current &&
      !(replacing && frame.metadata.message_type === "session_welcome")
    ) {
      return;
    }
    this.#resetKeepalive();
    const session = frame.payload.session;
    switch (frame.metadata.message_type) {
      case "session_welcome": {
        if (!session) return;
        this.#keepaliveMs = (session.keepalive_timeout_seconds ?? 10) * 1000;
        this.#resetKeepalive();
        this.#reconnectDelay = this.#options.reconnectDelayMs ?? 1000;
        if (replacing) {
          this.#current = socket;
          replacing.close(1000, "reconnected");
          this.#options.log.info("Twitch EventSub reconnected", { sessionId: session.id });
          return;
        }
        this.#options.subscribe(session.id).catch((error) => {
          this.#options.log.error("Couldn't subscribe to Twitch EventSub", {
            error: String(error),
          });
          // A session without subscriptions is closed by Twitch, which starts a new one.
        });
        return;
      }
      case "session_reconnect":
        if (session?.reconnect_url) this.#connect(session.reconnect_url, socket);
        return;
      case "notification": {
        if (this.#seen.has(frame.metadata.message_id)) return;
        this.#seen.add(frame.metadata.message_id);
        if (this.#seen.size > 10_000) {
          const oldest = this.#seen.values().next().value;
          if (oldest !== undefined) this.#seen.delete(oldest);
        }
        const type = frame.metadata.subscription_type ?? frame.payload.subscription?.type;
        if (type) this.#options.onEvent(type, frame.payload.event);
        return;
      }
      case "revocation":
        this.#options.log.error("Twitch revoked a subscription", {
          type: frame.payload.subscription?.type,
          status: frame.payload.subscription?.status,
          condition: frame.payload.subscription?.condition,
        });
        return;
    }
  }

  #resetKeepalive(): void {
    this.#clearKeepalive();
    this.#keepaliveTimer = setTimeout(
      () => {
        this.#options.log.warn("Twitch EventSub keepalive missed: starting a new session");
        const lost = this.#current;
        this.#current = null;
        lost?.close(4000, "keepalive missed");
        this.#scheduleFresh();
      },
      this.#keepaliveMs + (this.#options.keepaliveMarginMs ?? 5_000),
    );
  }

  #clearKeepalive(): void {
    if (this.#keepaliveTimer) clearTimeout(this.#keepaliveTimer);
    this.#keepaliveTimer = null;
  }

  #scheduleFresh(): void {
    if (this.#stopped) return;
    const delay = this.#reconnectDelay;
    this.#reconnectDelay = Math.min(delay * 2, 30_000);
    setTimeout(() => {
      if (!this.#stopped && !this.#current) this.#connect(this.#options.url, null);
    }, delay);
  }
}
