/** Controls whether a widget fetches and mounts immediately or waits until near the viewport. */
export type WidgetLoading = "eager" | "lazy";

/**
 * Calls `onReady` once `element` comes within `rootMargin` of the viewport. When
 * `IntersectionObserver` is unavailable (SSR, older browsers, non-browser tests), calls `onReady`
 * immediately. Returns a cleanup function that cancels observation.
 */
export const whenNearViewport = (
  element: HTMLElement,
  onReady: () => void,
  rootMargin = "400px 0px",
): (() => void) => {
  if (typeof IntersectionObserver === "undefined") {
    onReady();
    return () => {};
  }
  let fired = false;
  const observer = new IntersectionObserver(
    (entries) => {
      if (fired) return;
      if (entries.some((entry) => entry.isIntersecting)) {
        fired = true;
        observer.disconnect();
        onReady();
      }
    },
    { rootMargin },
  );
  observer.observe(element);
  return () => {
    fired = true;
    observer.disconnect();
  };
};
