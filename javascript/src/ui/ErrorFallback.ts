/**
 * Renders a minimal Trusted-Types-safe fallback inside `root` when a widget throws during render,
 * isolating the failure from the host application.
 */
export const renderWidgetCrashFallback = (
  root: HTMLElement | null | undefined,
  error: unknown,
  onError?: (error: unknown) => void,
): void => {
  if (onError) {
    try {
      onError(error);
    } catch {}
  } else if (typeof console !== "undefined") {
    console.error("[calmlens] Widget render failed:", error);
  }
  const doc = root?.ownerDocument;
  if (!root || !doc) return;
  const notice = doc.createElement("div");
  notice.setAttribute("data-cl-notice", "error");
  notice.setAttribute("role", "alert");
  const message = doc.createElement("p");
  message.textContent = "Something went wrong.";
  notice.append(message);
  root.replaceChildren(notice);
};
