import type { DiscussionLiveMessage } from "./Api";

const PERMANENT_CLOSE_CODES = new Set([1008, 4401, 4403, 4404]);
const MAX_CONSECUTIVE_FAILURES = 8;

export interface SubscribeToCommentsOptions {
  /** Called when the live socket reconnects after dropping so missed posts/counts can be reconciled. */
  onReconnect?: () => void;
  /** Interval for lightweight heartbeat checks, in milliseconds. Defaults to 30s. */
  pingIntervalMs?: number;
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
    if (typeof window !== "undefined") window.removeEventListener("online", onVisibilityOrOnline);
  };
  const waitToResume = () => {
    if (typeof document !== "undefined")
      document.addEventListener("visibilitychange", onVisibilityOrOnline);
    if (typeof window !== "undefined") window.addEventListener("online", onVisibilityOrOnline);
  };

  const scheduleReconnect = () => {
    if (unsubscribed) return;
    if (!canConnect()) {
      waitToResume();
      return;
    }
    if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      connect();
    }, jitter());
    delay = Math.min(30000, delay * 2);
  };

  const connect = () => {
    if (unsubscribed) return;
    if (!canConnect()) {
      waitToResume();
      return;
    }
    let active: WebSocket;
    try {
      active = new Socket(url);
    } catch {
      consecutiveFailures++;
      scheduleReconnect();
      return;
    }
    socket = active;
    let openedThisAttempt = false;
    active.addEventListener("open", () => {
      if (active !== socket) return;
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
    });
    active.addEventListener("message", (event) => {
      if (active !== socket) return;
      try {
        receive(JSON.parse(String(event.data)) as DiscussionLiveMessage);
      } catch {
        // Ignore messages from a newer protocol.
      }
    });
    active.addEventListener("close", (event) => {
      if (active !== socket) return;
      socket = undefined;
      stopHeartbeat();
      if (unsubscribed) return;
      const code = (event as CloseEvent | undefined)?.code;
      if (code !== undefined && PERMANENT_CLOSE_CODES.has(code)) return;
      if (!openedThisAttempt) consecutiveFailures++;
      scheduleReconnect();
    });
  };
  connect();
  return () => {
    unsubscribed = true;
    clearTimeout(timer);
    timer = undefined;
    stopHeartbeat();
    stopWait();
    const active = socket;
    socket = undefined;
    active?.close();
  };
}
