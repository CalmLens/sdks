import type { CommentLiveMessage } from "./Api";

/** One reconnecting subscription per mounted thread, on web and React Native. */
export function subscribeToComments(
  url: string,
  Socket: typeof WebSocket,
  receive: (message: CommentLiveMessage) => void,
) {
  let socket: WebSocket | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let delay = 1000;
  const connect = () => {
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
        receive(JSON.parse(String(event.data)) as CommentLiveMessage);
      } catch {
        // Ignore messages from a newer protocol.
      }
    });
    active.addEventListener("close", () => {
      if (active !== socket) return;
      socket = undefined;
      timer = setTimeout(connect, delay);
      delay = Math.min(30000, delay * 2);
    });
  };
  connect();
  return () => {
    clearTimeout(timer);
    const active = socket;
    socket = undefined;
    active?.close();
  };
}
