import type { DiscussionLiveMessage } from "./Api";

/** One reconnecting subscription per mounted thread. */
export function subscribeToComments(
  url: string,
  Socket: typeof WebSocket,
  receive: (message: DiscussionLiveMessage) => void,
) {
  let socket: WebSocket | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let unsubscribed = false;
  let delay = 1000;
  const jitter = () => Math.round(delay * (0.75 + Math.random() * 0.5));
  const canConnect = () =>
    (typeof document === "undefined" || document.visibilityState !== "hidden") &&
    (typeof navigator === "undefined" || navigator.onLine !== false);

  const onResume = () => {
    if (unsubscribed || socket || timer || !canConnect()) return;
    stopWait();
    connect();
  };
  const stopWait = () => {
    if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onResume);
    if (typeof window !== "undefined") window.removeEventListener("online", onResume);
  };
  const waitToResume = () => {
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", onResume);
    if (typeof window !== "undefined") window.addEventListener("online", onResume);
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
      return;
    }
    socket = active;
    active.addEventListener("open", () => {
      delay = 1000;
    });
    active.addEventListener("message", (event) => {
      if (active !== socket) return;
      try {
        receive(JSON.parse(String(event.data)) as DiscussionLiveMessage);
      } catch {
        // Ignore messages from a newer protocol.
      }
    });
    active.addEventListener("close", () => {
      if (active !== socket) return;
      socket = undefined;
      if (unsubscribed) return;
      if (!canConnect()) {
        waitToResume();
        return;
      }
      timer = setTimeout(() => {
        timer = undefined;
        connect();
      }, jitter());
      delay = Math.min(30000, delay * 2);
    });
  };
  connect();
  return () => {
    unsubscribed = true;
    clearTimeout(timer);
    timer = undefined;
    stopWait();
    const active = socket;
    socket = undefined;
    active?.close();
  };
}
