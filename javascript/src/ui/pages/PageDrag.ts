// Drags an item of a row by its handle. The row stays as it is while the item follows the pointer and
// a line marks where it will go, and changes once, when it's let go.

interface PageDragOptions {
  /** What scrolls, which the list is in. */
  scroller: HTMLElement;
  items: readonly HTMLElement[];
  from: number;
  /** Shows where it will go. A layout of the app's own may have none. */
  marker?: HTMLElement;
  onDrop(to: number): void;
  onEnd(): void;
}

/** How close to an edge the pointer scrolls the row, and how fast, in CSS pixels. */
const EDGE = 56;
const FASTEST = 900;

export const startPageDrag = (
  event: PointerEvent,
  { scroller, items, from, marker, onDrop, onEnd }: PageDragOptions,
): (() => void) => {
  const item = items[from]!;
  const { pointerId, clientX: startX } = event;
  const startScroll = scroller.scrollLeft;
  const isRtl = getComputedStyle(scroller).direction === "rtl";
  const listening = new AbortController();
  const { signal } = listening;
  let x = startX;
  let to = from;
  let frame = 0;
  let last = 0;

  const place = () => {
    const box = scroller.getBoundingClientRect();
    const pointer = Math.min(Math.max(x, box.left), box.right);
    // From where each is laid out, which the one that follows the pointer isn't.
    let before = 0;
    for (const [index, other] of items.entries()) {
      if (index === from) continue;
      const { left, width } = other.getBoundingClientRect();
      const middle = left + width / 2;
      if (isRtl ? pointer < middle : pointer > middle) before += 1;
    }
    to = before;
    item.style.translate = `${x - startX + scroller.scrollLeft - startScroll}px 0`;
    if (!marker) return;
    marker.hidden = to === from;
    if (marker.hidden) return;
    const others = items.filter((_, index) => index !== from);
    const next = others[to];
    const beside = (next ?? others[to - 1])!.getBoundingClientRect();
    const isLeft = Boolean(next) !== isRtl;
    const offset = marker.offsetParent?.getBoundingClientRect().left ?? 0;
    marker.style.left = `${(isLeft ? beside.left - 6 : beside.right + 6) - offset - 1.5}px`;
  };
  const scroll = (now: number) => {
    const { left, right, width } = scroller.getBoundingClientRect();
    const edge = Math.min(EDGE, width / 3);
    const past = x < left + edge ? x - left - edge : x > right - edge ? x - right + edge : 0;
    if (past && last) {
      const speed = Math.max(-1, Math.min(1, past / edge)) * FASTEST;
      scroller.scrollLeft += (speed * (now - last)) / 1000;
      place();
    }
    last = now;
    frame = requestAnimationFrame(scroll);
  };
  const stop = () => {
    if (signal.aborted) return;
    listening.abort();
    cancelAnimationFrame(frame);
    item.style.translate = "";
    item.removeAttribute("data-cl-dragging");
    if (marker) marker.hidden = true;
    onEnd();
  };

  item.setAttribute("data-cl-dragging", "");
  window.addEventListener(
    "pointermove",
    (moved) => {
      if (moved.pointerId !== pointerId) return;
      x = moved.clientX;
      place();
    },
    { signal },
  );
  window.addEventListener(
    "pointerup",
    (ended) => {
      if (ended.pointerId !== pointerId) return;
      stop();
      if (to !== from) onDrop(to);
    },
    { signal },
  );
  window.addEventListener(
    "pointercancel",
    (ended) => {
      if (ended.pointerId === pointerId) stop();
    },
    { signal },
  );
  window.addEventListener(
    "keydown",
    (pressed) => {
      if (pressed.key !== "Escape") return;
      pressed.preventDefault();
      pressed.stopPropagation();
      stop();
    },
    { signal, capture: true },
  );
  frame = requestAnimationFrame(scroll);
  return stop;
};
