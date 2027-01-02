import type { DiscussionLiveMessage, WidgetPost } from "./Api";

/**
 * A post the widget shows, updated by a live message. The message goes to every reader, so it says
 * nothing of whose post it is, and a masked one lacks its author's own words: the text the author
 * was given stays, unless the post was edited since.
 */
export const mergeLivePost = (existing: WidgetPost, incoming: WidgetPost): WidgetPost => {
  const keepsText =
    existing.own && Boolean(incoming.masked) && existing.editedAt === incoming.editedAt;
  return {
    ...incoming,
    ...(keepsText && { body: existing.body, title: existing.title }),
    masked: incoming.masked,
    liked: existing.liked,
    own: existing.own,
    replies: existing.replies,
  };
};

const PERMANENT_CLOSE_CODES = new Set([1008, 4401, 4403, 4404]);
const MAX_CONSECUTIVE_FAILURES = 8;
const CANCEL_SOCKET = Symbol("cancelSocket");

export interface SubscribeToCommentsOptions {
  /** Called when the live socket reconnects after dropping so missed posts/counts can be reconciled. */
  onReconnect?: () => void;
  /** Interval for lightweight heartbeat checks, in milliseconds. Defaults to 30s. */
  pingIntervalMs?: number;
  /** The subprotocols each connection offers, such as a private thread's reader's session. */
  protocols?: () => string[] | Promise<string[]>;
  /**
   * Called when the subscription ends by itself: the server closed it for good, such as for a reader
   * it no longer allows, or it couldn't connect several times in a row.
   */
  onEnd?: () => void;
}

/** One reconnecting subscription per mounted thread. */
export function subscribeToComments(
  url: string,
  Socket: typeof WebSocket,
  receive: (message: DiscussionLiveMessage) => void,
  options: SubscribeToCommentsOptions = {},
) {
  let socket: WebSocket | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let unsubscribed = false;
  let hasConnected = false;
  /** Getting what to offer, before there is a socket */
  let preparing = false;
  let consecutiveFailures = 0;
  let delay = 1000;
  const pingMs = options.pingIntervalMs ?? 30_000;
  const jitter = () => Math.round(delay * (0.75 + Math.random() * 0.5));
  const canConnect = () =>
    (typeof document === "undefined" || document.visibilityState !== "hidden") &&
    (typeof navigator === "undefined" || navigator.onLine !== false);

  const stopHeartbeat = () => {
    if (heartbeat !== undefined) {
      clearInterval(heartbeat);
      heartbeat = undefined;
    }
  };

  const onVisibilityOrOnline = () => {
    if (unsubscribed || !canConnect()) return;
    if (!socket && !timer) {
      stopWait();
      connect();
    } else if (socket && typeof socket.readyState === "number" && socket.readyState >= 2) {
      // Zombie socket after waking from background/sleep.
      socket = undefined;
      stopHeartbeat();
      connect();
    }
  };
  const stopWait = () => {
    if (typeof document !== "undefined")
      document.removeEventListener("visibilitychange", onVisibilityOrOnline);
    // React Native has a `window` with no events.
    if (typeof window !== "undefined") window.removeEventListener?.("online", onVisibilityOrOnline);
  };
  const waitToResume = () => {
    if (typeof document !== "undefined")
      document.addEventListener("visibilitychange", onVisibilityOrOnline);
    if (typeof window !== "undefined") window.addEventListener?.("online", onVisibilityOrOnline);
  };

  const scheduleReconnect = () => {
    if (unsubscribed) return;
    if (!canConnect()) {
      waitToResume();
      return;
    }
    if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
      options.onEnd?.();
      return;
    }
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      connect();
    }, jitter());
    delay = Math.min(30000, delay * 2);
  };

  const connect = () => {
    if (unsubscribed || preparing) return;
    if (!canConnect()) {
      waitToResume();
      return;
    }
    const failed = () => {
      consecutiveFailures++;
      scheduleReconnect();
    };
    try {
      const protocols = options.protocols?.();
      if (!protocols || Array.isArray(protocols)) {
        open(protocols);
        return;
      }
      preparing = true;
      protocols
        .then((offered) => {
          if (!unsubscribed) open(offered);
        })
        .catch(failed)
        .finally(() => {
          preparing = false;
        });
    } catch {
      failed();
    }
  };

  const open = (protocols: string[] | undefined) => {
    const active = protocols ? new Socket(url, protocols) : new Socket(url);
    socket = active;
    let openedThisAttempt = false;
    let cancelled = false;
    let onOpen: () => void;
    let onMessage: (event: MessageEvent) => void;
    let onClose: (event: CloseEvent) => void;
    const clearHandlers = () => {
      active.removeEventListener?.("open", onOpen);
      active.removeEventListener?.("message", onMessage);
      active.removeEventListener?.("close", onClose);
    };
    onOpen = () => {
      if (cancelled || active !== socket) {
        clearHandlers();
        active.close();
        return;
      }
      const reconnecting = hasConnected;
      hasConnected = true;
      openedThisAttempt = true;
      consecutiveFailures = 0;
      delay = 1000;
      stopHeartbeat();
      if (pingMs > 0) {
        heartbeat = setInterval(() => {
          if (active !== socket || unsubscribed) {
            stopHeartbeat();
            return;
          }
          if (
            typeof active.readyState === "number" &&
            active.readyState === 1 &&
            typeof active.send === "function"
          ) {
            try {
              active.send('{"type":"ping"}');
            } catch {
              active.close?.();
            }
          }
        }, pingMs);
      }
      if (reconnecting) options.onReconnect?.();
    };
    onMessage = (event) => {
      if (cancelled || active !== socket) return;
      try {
        receive(JSON.parse(String(event.data)) as DiscussionLiveMessage);
      } catch {
        // Ignore messages from a newer protocol.
      }
    };
    onClose = (event) => {
      clearHandlers();
      if (cancelled || active !== socket) return;
      socket = undefined;
      stopHeartbeat();
      if (unsubscribed) return;
      const code = (event as CloseEvent | undefined)?.code;
      if (code !== undefined && PERMANENT_CLOSE_CODES.has(code)) {
        options.onEnd?.();
        return;
      }
      if (!openedThisAttempt) consecutiveFailures++;
      scheduleReconnect();
    };
    active.addEventListener("open", onOpen);
    active.addEventListener("message", onMessage);
    active.addEventListener("close", onClose);
    (active as WebSocket & { [CANCEL_SOCKET]?: () => void })[CANCEL_SOCKET] = () => {
      cancelled = true;
      active.removeEventListener?.("message", onMessage);
      if (active.readyState === 0) {
        // Closing a CONNECTING WebSocket synchronously logs a browser warning; let open/close clean up.
        return;
      }
      clearHandlers();
      active.close();
    };
  };
  connect();
  return () => {
    unsubscribed = true;
    clearTimeout(timer);
    timer = undefined;
    stopHeartbeat();
    stopWait();
    const active = socket as (WebSocket & { [CANCEL_SOCKET]?: () => void }) | undefined;
    socket = undefined;
    active?.[CANCEL_SOCKET]?.();
  };
}
