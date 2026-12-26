// The control waveforms and filmstrips share: it plays, seeks, shows the time and trims, along
// whatever each of them draws. It's drawn with `Draw` rather than lit-html, as it changes on every
// frame.

import { type Child, type Draw, pageDraw } from "../Dom";
import type { IconName } from "../Icons";
import { type CalmLensMessages, formatMessage, resolveMessages } from "../Messages";
import type { WidgetHandle, WidgetLook } from "../MountedWidget";
import { serverDraw } from "../ServerHtml";
import { serverRoot } from "../ServerTheme";
import { type ThemeSync, themeSync } from "../UploaderTheme";
import { formatTime } from "./Time";

/** The part that plays, in seconds. */
export interface TimelineRange {
  start: number;
  end: number;
}

/** What waveforms and filmstrips both take. */
export interface TimelineOptions extends WidgetLook {
  /**
   * The `<audio>` or `<video>` it controls: the element, a React ref to it, or its `id`. Without
   * one, give it `currentTime`, `duration` and `playing`, and act on `onSeek` and
   * `onPlayingChange`.
   */
  media?: HTMLMediaElement | { readonly current: HTMLMediaElement | null } | string | null;
  /** The position in seconds, without `media`. */
  currentTime?: number;
  /** The length in seconds, until `media` has loaded or without it. */
  duration?: number;
  /** Whether it's playing, without `media`. */
  playing?: boolean;
  /**
   * Marks the part that plays, and `media` plays only that. With `onRangeChange`, it has a handle
   * at each end to trim with.
   */
  range?: TimelineRange;
  /** The shortest `range` the handles leave, in seconds; defaults to 0.1. */
  minRange?: number;
  /** Leaves out the play button and the times. */
  trackOnly?: boolean;
  /** What it plays, for screen readers. */
  label?: string;
  disabled?: boolean;
  /** Replaces its text. */
  messages?: Partial<CalmLensMessages>;
  /** The visitor moved to this many seconds. */
  onSeek?: (seconds: number) => void;
  /** The visitor pressed play (`true`) or pause. */
  onPlayingChange?: (playing: boolean) => void;
  /** The visitor is moving a handle. Pass the range you keep back as `range`. */
  onRangeChange?: (range: TimelineRange, moved: "start" | "end") => void;
}

export const TIMELINE_OPTION_NAMES = [
  "media",
  "currentTime",
  "duration",
  "playing",
  "range",
  "minRange",
  "trackOnly",
  "label",
  "disabled",
  "messages",
  "theme",
  "font",
  "icons",
  "onSeek",
  "onPlayingChange",
  "onRangeChange",
] as const satisfies readonly (keyof TimelineOptions)[];

/** The options a custom element also takes as attributes. */
export const TIMELINE_ATTRIBUTES = {
  media: "text",
  currentTime: "number",
  duration: "number",
  playing: "boolean",
  minRange: "number",
  trackOnly: "boolean",
  label: "text",
  disabled: "boolean",
} as const;

export interface TimelineWidget<O extends TimelineOptions> extends WidgetHandle<O> {
  play(): void;
  pause(): void;
}

/** What shows along the track, drawn from the options. */
export type TimelineArt<O> = (draw: Draw, options: O) => Child[];

type Edge = "start" | "end";
const EDGES = ["start", "end"] as const;

/** Reaches either side of a handle, in pixels, for a pointer to take it. */
const HANDLE_REACH = { mouse: 14, touch: 24 };
/** How far a finger moves before it scrubs, so a scroll that starts here doesn't seek. */
const TOUCH_SLOP = 6;
const HAVE_METADATA = 1;

const finite = (value: number | undefined): number =>
  value !== undefined && Number.isFinite(value) && value > 0 ? value : 0;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

const percent = (seconds: number, duration: number) =>
  `${duration > 0 ? Math.round(clamp(seconds / duration, 0, 1) * 1e5) / 1e3 : 0}%`;

/** What can change while it's on the page. */
interface TimelineState {
  time: number;
  duration: number;
  playing: boolean;
}

/** The whole control as it first shows, on a page or a server. */
const drawTimeline = (
  draw: Draw,
  options: TimelineOptions,
  state: TimelineState,
  art: Child[],
): Child[] => {
  const { el } = draw;
  const { icons, range, disabled, trackOnly } = options;
  const { time, duration, playing } = state;
  const messages = resolveMessages(options.messages);
  const trims = Boolean(range && options.onRangeChange);
  const tenths = Boolean(range);
  const ended = Math.min(range?.end ?? duration, duration);
  const slider = (part: string, label: string, value: number) =>
    el("input", {
      type: "range",
      "data-cl-part": part,
      "aria-label": label,
      min: 0,
      max: duration || 1,
      step: 0.1,
      value,
      "aria-valuetext": formatTime(value, tenths),
      disabled: disabled || !duration,
    });
  // They're all there, so pressing play swaps one for another without drawing.
  const icon = (name: IconName, shown: boolean) => {
    const svg = draw.icon(name, icons);
    svg.setAttribute("data-cl-icon", name);
    // The built-in ones are solid. One of the app's own is drawn as it asks to be.
    if (!icons?.[name]) svg.setAttribute("data-cl-solid", "");
    if (shown) svg.setAttribute("data-cl-shown", "");
    return svg;
  };
  return [
    !trackOnly &&
      el(
        "button",
        {
          type: "button",
          "data-cl-button": "primary",
          "data-cl-part": "timeline-play",
          "aria-label": playing ? messages.pause : messages.play,
          disabled,
        },
        [icon("play", !playing), icon("pause", playing), icon("spinner", false)],
      ),
    el(
      "div",
      {
        "data-cl-part": "timeline-track",
        "data-cl-disabled": disabled || !duration,
        "data-cl-ranged": Boolean(range),
        "data-cl-trims": trims,
        dir: "ltr",
        style: [
          `--calmlens-played: ${percent(time, duration)}`,
          range && `--calmlens-clip-start: ${percent(range.start, duration)}`,
          range && `--calmlens-clip-end: ${duration ? percent(range.end, duration) : "100%"}`,
        ]
          .filter(Boolean)
          .join("; "),
      },
      [
        ...art,
        range && el("span", { "data-cl-part": "timeline-clip" }),
        el("span", { "data-cl-part": "timeline-cursor" }),
        el("span", { "data-cl-part": "timeline-playhead", hidden: !time }),
        slider("timeline-position", messages.audioPosition, time),
        ...(range && trims
          ? EDGES.map((edge) =>
              el("span", { "data-cl-part": "timeline-handle", "data-cl-edge": edge }, [
                slider(
                  "timeline-edge",
                  edge === "start" ? messages.clipStart : messages.clipEnd,
                  range[edge],
                ),
              ]),
            )
          : []),
      ],
    ),
    !trackOnly &&
      el(
        "button",
        {
          type: "button",
          "data-cl-button": "icon",
          "data-cl-part": "timeline-unmute",
          "aria-label": messages.unmute,
          hidden: true,
        },
        [draw.icon("muted", icons)],
      ),
    !trackOnly &&
      el("div", { "data-cl-part": "timeline-times" }, [
        el("span", { "data-cl-part": "timeline-time", "data-cl-time": "current" }, [
          formatTime(time, tenths),
        ]),
        range &&
          el("span", { "data-cl-part": "timeline-time", "data-cl-time": "clip" }, [
            `${formatTime(range.start, true)} – ${formatTime(ended, true)}`,
          ]),
        el("span", { "data-cl-part": "timeline-time", "data-cl-time": "duration" }, [
          duration ? formatTime(duration, tenths) : "–:––",
        ]),
        el("span", { "data-cl-part": "timeline-error", role: "status" }),
      ]),
  ];
};

const initialState = ({ currentTime, duration, playing }: TimelineOptions): TimelineState => ({
  time: finite(currentTime),
  duration: finite(duration),
  playing: Boolean(playing),
});

/** The attributes on the control's own element. */
export const timelineRoot = ({ label, trackOnly }: TimelineOptions) => ({
  role: "group",
  "aria-label": label || undefined,
  "data-cl-track-only": trackOnly ? "" : undefined,
});

/** What a server sends of one: `name` is its `data-cl-widget`. */
export const timelinePreview = <O extends TimelineOptions>(name: string, art: TimelineArt<O>) => {
  const children = (draw: Draw, options: O) =>
    drawTimeline(draw, options, initialState(options), art(draw, options));
  return {
    /** The control in an element of its own, for another widget to mount it on. */
    widget: (draw: Draw, options: O) =>
      draw.el("div", { "data-cl-widget": name, ...timelineRoot(options) }, children(draw, options)),
    html: (options: O): string => children(serverDraw, options).filter(Boolean).join(""),
    root: (options: O) => ({ ...serverRoot(name, options), ...timelineRoot(options) }),
  };
};

interface Drag {
  pointer: number;
  /** Which handle, or none for the position. */
  edge?: Edge;
  startX: number;
  /** From the pointer to the handle it took, in seconds. */
  offset: number;
  /** A finger's may still turn out to be a scroll. */
  moving: boolean;
}

export abstract class Timeline<O extends TimelineOptions> implements TimelineWidget<O> {
  protected options: O;
  #state: TimelineState;
  readonly #theme: ThemeSync;
  #structure = "";
  #media: HTMLMediaElement | undefined;
  #listening: AbortController | undefined;
  /** Where to start once the media has loaded enough to seek. */
  #pending: number | undefined;
  #range: TimelineRange | undefined;
  #waiting = false;
  #failed = false;
  #drag: Drag | undefined;
  /** Where the position is dragged to, until it's let go. */
  #preview: number | undefined;
  #frame = 0;
  protected destroyed = false;

  constructor(
    protected readonly root: HTMLElement,
    readonly name: string,
    options: O,
  ) {
    this.options = options;
    this.#state = initialState(options);
    this.#range = options.range;
    this.#theme = themeSync(root);
    root.setAttribute("data-cl-widget", name);
  }

  mount(): this {
    this.#applyOptions();
    return this;
  }

  /** What shows along the track, now. */
  protected abstract art(): Child[];
  /** What `art` depends on, to draw it again only when that changes. */
  protected abstract artKey(): unknown;
  /** Reads what `art` needs, when the options or the media have changed. */
  protected load(): void {}
  /** The track is drawn, for what `art` can't say. */
  protected drawn(_track: HTMLElement): void {}
  /** A length to go by until the media or the options have one. */
  protected get knownDuration(): number | undefined {
    return undefined;
  }

  update(options: O): void {
    if (this.destroyed) return;
    this.options = options;
    this.#range = options.range;
    this.#applyOptions();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.#listening?.abort();
    cancelAnimationFrame(this.#frame);
    this.#theme.stop();
    this.root.replaceChildren();
  }

  play(): void {
    const media = this.#media;
    if (this.options.disabled) return;
    if (!media) {
      this.options.onPlayingChange?.(true);
      return;
    }
    if (this.#failed) {
      this.#failed = false;
      media.load();
    }
    const range = this.#range;
    if (range && (this.#state.time < range.start || this.#state.time >= range.end - 0.05))
      this.#move(range.start);
    // Refused without a visitor's click, or stopped by `pause`: the element's events say so.
    media.play()?.catch(() => this.#sync());
  }

  pause(): void {
    if (this.#media) this.#media.pause();
    else this.options.onPlayingChange?.(false);
  }

  #applyOptions(): void {
    const { root } = this;
    this.#theme.update(this.options);
    for (const [name, value] of Object.entries(timelineRoot(this.options))) {
      if (value === undefined) root.removeAttribute(name);
      else if (root.getAttribute(name) !== value) root.setAttribute(name, value);
    }
    this.#connect();
    this.load();
    this.redraw();
  }

  protected get media(): HTMLMediaElement | undefined {
    return this.#media;
  }

  protected get duration(): number {
    return this.#state.duration;
  }

  /** Shows the art as it is now, once it has changed. */
  protected redraw(): void {
    this.#readState();
    this.#draw();
    this.#show();
  }

  #part<E extends HTMLElement = HTMLElement>(name: string): E | null {
    return this.root.querySelector<E>(`[data-cl-part="${name}"]`);
  }

  /** Draws the elements again when there are others to show. Their values are set by `#show`. */
  #draw(): void {
    const { trackOnly, icons, onRangeChange } = this.options;
    const key = JSON.stringify([
      this.artKey(),
      Boolean(this.#range),
      Boolean(onRangeChange),
      trackOnly,
      icons,
    ]);
    if (key === this.#structure) return;
    this.#structure = key;
    const focused = this.root.contains(this.root.ownerDocument.activeElement)
      ? [...this.root.querySelectorAll("button, input")].indexOf(
          this.root.ownerDocument.activeElement as HTMLElement,
        )
      : -1;
    this.#drag = undefined;
    this.#preview = undefined;
    const children = drawTimeline(
      pageDraw,
      { ...this.options, range: this.#range },
      this.#state,
      this.art(),
    ).filter(Boolean) as Node[];
    this.root.replaceChildren(...children);
    this.#listen();
    this.root.querySelectorAll<HTMLElement>("button, input")[focused]?.focus();
  }

  #listen(): void {
    const track = this.#part("timeline-track")!;
    this.drawn(track);
    this.#part("timeline-play")?.addEventListener("click", () => this.#toggle());
    this.#part("timeline-unmute")?.addEventListener("click", () => {
      if (this.#media) this.#media.muted = false;
      // The button goes once there's sound.
      this.#part("timeline-play")?.focus();
    });
    const position = this.#part<HTMLInputElement>("timeline-position")!;
    position.addEventListener("input", () => this.#seek(Number(position.value)));
    position.addEventListener("keydown", (event) => this.#positionKey(event));
    for (const handle of track.querySelectorAll<HTMLElement>('[data-cl-part="timeline-handle"]')) {
      const edge = handle.dataset.clEdge as Edge;
      const input = handle.querySelector("input")!;
      input.addEventListener("input", () => this.#trim(edge, Number(input.value)));
      input.addEventListener("keydown", (event) => this.#edgeKey(event, edge));
    }
    // A slider focused by the mouse shows no ring until a key is used.
    track.addEventListener("focusout", () => track.removeAttribute("data-cl-pointed"));
    track.addEventListener("pointerdown", (event) => this.#down(event, track));
    track.addEventListener("pointermove", (event) => this.#pointer(event, track));
    track.addEventListener("pointerup", (event) => this.#up(event, track));
    track.addEventListener("pointercancel", () => this.#cancel(track));
    track.addEventListener("lostpointercapture", () => this.#cancel(track));
    track.addEventListener("pointerleave", () => track.removeAttribute("data-cl-hover"));
  }

  #connect(): void {
    const { media: given } = this.options;
    const media =
      typeof given === "string"
        ? this.root.ownerDocument.getElementById(given)
        : given && "current" in given
          ? given.current
          : given;
    if ((media ?? undefined) === this.#media) return;
    this.#listening?.abort();
    this.#media = (media as HTMLMediaElement | null) ?? undefined;
    this.#pending = undefined;
    this.#waiting = false;
    this.#failed = false;
    if (!this.#media) return;
    const element = this.#media;
    const listening = new AbortController();
    this.#listening = listening;
    const { signal } = listening;
    const on = (names: string[], listener: () => void) => {
      for (const name of names)
        element.addEventListener(
          name,
          () => {
            listener();
            this.#sync();
          },
          { signal },
        );
    };
    on(["play", "pause", "ended", "timeupdate", "seeked", "durationchange", "volumechange"], () => {
      if (element.paused) this.#waiting = false;
    });
    on(["waiting"], () => {
      this.#waiting = true;
    });
    on(["playing", "canplay"], () => {
      this.#waiting = false;
      this.#failed = false;
    });
    on(["loadedmetadata"], () => {
      if (this.#pending !== undefined) element.currentTime = this.#pending;
      this.#pending = undefined;
    });
    // Another file: it starts from the beginning.
    on(["emptied"], () => {
      this.#waiting = false;
      this.#failed = false;
      this.#preview = undefined;
    });
    element.addEventListener(
      "error",
      () =>
        // A stream that fails is replaced by the file, which clears the element's error.
        setTimeout(() => {
          if (signal.aborted) return;
          this.#failed = Boolean(element.error);
          this.#sync();
        }),
      { signal },
    );
    this.#failed = Boolean(element.error);
  }

  #readState(): void {
    const { currentTime, playing } = this.options;
    const media = this.#media;
    const duration =
      finite(media?.duration) || finite(this.options.duration) || finite(this.knownDuration);
    this.#state = media
      ? {
          time: this.#pending ?? media.currentTime,
          duration,
          playing: !media.paused && !media.ended,
        }
      : { time: finite(currentTime), duration, playing: Boolean(playing) };
  }

  #sync(): void {
    if (this.destroyed) return;
    this.#readState();
    this.#keepInRange();
    this.#show();
    if (this.#state.playing && this.#media && !this.#frame)
      this.#frame = requestAnimationFrame(() => {
        this.#frame = 0;
        this.#sync();
      });
  }

  /** Stops at the end of the range, which the browser knows nothing of. */
  #keepInRange(): void {
    const range = this.#range;
    if (!range || !this.#media || !this.#state.playing || this.#state.time < range.end) return;
    this.#media.pause();
    this.#move(range.end);
  }

  /** Puts the current values on the elements. */
  #show(): void {
    const { duration, playing } = this.#state;
    const { disabled } = this.options;
    const messages = resolveMessages(this.options.messages);
    const range = this.#range;
    const tenths = Boolean(range);
    const time = this.#preview ?? this.#state.time;
    const track = this.#part("timeline-track");
    if (!track) return;
    const off = Boolean(disabled || !duration);
    track.toggleAttribute("data-cl-disabled", off);
    this.#part("timeline-playhead")!.hidden = !time;
    track.style.setProperty("--calmlens-played", percent(time, duration));
    if (range) {
      track.style.setProperty("--calmlens-clip-start", percent(range.start, duration));
      track.style.setProperty(
        "--calmlens-clip-end",
        duration ? percent(range.end, duration) : "100%",
      );
    }
    const slide = (input: HTMLInputElement, label: string, value: number, spoken: string) => {
      const max = String(duration || 1);
      if (input.max !== max) input.max = max;
      if (input.disabled !== off) input.disabled = off;
      const shown = String(Math.round(value * 10) / 10);
      if (input.value !== shown) input.value = shown;
      setAttribute(input, "aria-label", label);
      setAttribute(input, "aria-valuetext", spoken);
    };
    const total = formatTime(duration, tenths);
    slide(
      this.#part<HTMLInputElement>("timeline-position")!,
      messages.audioPosition,
      time,
      formatMessage(messages.audioTime, { time: formatTime(time, tenths), duration: total }),
    );
    for (const handle of track.querySelectorAll<HTMLElement>('[data-cl-part="timeline-handle"]')) {
      const edge = handle.dataset.clEdge as Edge;
      const value = range?.[edge] ?? 0;
      slide(
        handle.querySelector("input")!,
        edge === "start" ? messages.clipStart : messages.clipEnd,
        value,
        formatTime(value, true),
      );
    }

    const button = this.#part<HTMLButtonElement>("timeline-play");
    if (button) {
      setAttribute(button, "aria-label", playing ? messages.pause : messages.play);
      button.disabled = Boolean(disabled);
      const shown = this.#waiting && playing ? "spinner" : playing ? "pause" : "play";
      for (const icon of button.children)
        icon.toggleAttribute("data-cl-shown", icon.getAttribute("data-cl-icon") === shown);
    }
    const unmute = this.#part("timeline-unmute");
    if (unmute) {
      unmute.hidden = !this.#media?.muted;
      setAttribute(unmute, "aria-label", messages.unmute);
    }
    const text = (selector: string, value: string) => {
      const element = this.root.querySelector(selector);
      if (element && element.textContent !== value) element.textContent = value;
    };
    text('[data-cl-time="current"]', formatTime(time, tenths));
    text('[data-cl-time="duration"]', duration ? total : "–:––");
    if (range)
      text(
        '[data-cl-time="clip"]',
        `${formatTime(range.start, true)} – ${formatTime(duration ? Math.min(range.end, duration) : range.end, true)}`,
      );
    text('[data-cl-part="timeline-error"]', this.#failed ? messages.audioFailed : "");
  }

  #toggle(): void {
    if (this.#state.playing) this.pause();
    else this.play();
  }

  /** Moves the media without telling `onSeek`. */
  #move(seconds: number): void {
    const media = this.#media;
    this.#state = { ...this.#state, time: seconds };
    if (!media) return;
    if (media.readyState >= HAVE_METADATA) media.currentTime = seconds;
    else this.#pending = seconds;
  }

  #seek(seconds: number): void {
    const { duration } = this.#state;
    if (this.options.disabled || !duration) return;
    const range = this.#range;
    const time = clamp(
      seconds,
      range?.start ?? 0,
      Math.max(range?.start ?? 0, Math.min(range?.end ?? duration, duration)),
    );
    this.#move(time);
    this.#show();
    this.options.onSeek?.(time);
  }

  #trim(edge: Edge, seconds: number): void {
    const { duration } = this.#state;
    const { onRangeChange, disabled, minRange = 0.1 } = this.options;
    const range = this.#range;
    if (!range || !onRangeChange || disabled || !duration) return;
    // Tenths of a second, which is as fine as the times it shows.
    const tenth = Math.round(seconds * 10) / 10;
    const end = Math.min(range.end, duration);
    const next =
      edge === "start"
        ? { start: clamp(tenth, 0, Math.max(0, end - minRange)), end }
        : {
            start: range.start,
            end: clamp(tenth, Math.min(duration, range.start + minRange), duration),
          };
    if (next.start !== range.start || next.end !== range.end) {
      this.#range = next;
      onRangeChange(next, edge);
    }
    this.#show();
  }

  #positionKey(event: KeyboardEvent): void {
    this.#part("timeline-track")?.removeAttribute("data-cl-pointed");
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === " " || event.key === "Enter") {
      event.preventDefault();
      if (!event.repeat) this.#toggle();
      return;
    }
    const { time, duration } = this.#state;
    // Five seconds, or less of a short sound.
    const step = duration >= 60 ? 5 : duration >= 10 ? 1 : 0.1;
    const to = keyTarget(event, time, step, step * 5, duration);
    if (to !== undefined) this.#seek(to);
  }

  #edgeKey(event: KeyboardEvent, edge: Edge): void {
    this.#part("timeline-track")?.removeAttribute("data-cl-pointed");
    if (event.altKey || event.ctrlKey || event.metaKey || !this.#range) return;
    const step = event.shiftKey ? 1 : 0.1;
    const to = keyTarget(event, this.#range[edge], step, 1, this.#state.duration);
    if (to !== undefined) this.#trim(edge, to);
  }

  #timeAt(clientX: number, track: HTMLElement): number {
    const { left, width } = track.getBoundingClientRect();
    return width > 0 ? ((clientX - left) / width) * this.#state.duration : 0;
  }

  #down(event: PointerEvent, track: HTMLElement): void {
    const { duration } = this.#state;
    if (event.button !== 0 || this.#drag || this.options.disabled || !duration) return;
    const time = this.#timeAt(event.clientX, track);
    const touch = event.pointerType === "touch";
    const { width } = track.getBoundingClientRect();
    const pixels = (seconds: number) => (seconds / duration) * width;
    const range = this.options.onRangeChange && this.#range;
    let edge: Edge | undefined;
    if (range) {
      const reach = HANDLE_REACH[touch ? "touch" : "mouse"];
      // Each handle stands just outside its end of the range.
      const distance = {
        start: Math.abs(pixels(time - range.start) + 6),
        end: Math.abs(pixels(time - Math.min(range.end, duration)) - 6),
      };
      const nearest = distance.start <= distance.end ? "start" : "end";
      if (distance[nearest] <= reach) edge = nearest;
    }
    track.setPointerCapture?.(event.pointerId);
    this.#drag = {
      pointer: event.pointerId,
      edge,
      startX: event.clientX,
      offset: edge && range ? Math.min(range[edge], duration) - time : 0,
      moving: !touch,
    };
    // Stops a drag from selecting the page's text. The keyboard then works from where it was used.
    if (!touch) {
      event.preventDefault();
      const input = edge
        ? track.querySelector<HTMLElement>(`[data-cl-edge="${edge}"] input`)
        : this.#part("timeline-position");
      input?.focus({ preventScroll: true });
      track.setAttribute("data-cl-pointed", "");
      if (!edge) this.#preview = clamp(time, 0, duration);
    }
    if (this.#drag.moving) track.setAttribute("data-cl-dragging", "");
    this.#show();
  }

  #pointer(event: PointerEvent, track: HTMLElement): void {
    const { duration } = this.#state;
    if (event.pointerType === "mouse" && !this.#drag && duration && !this.options.disabled) {
      const time = clamp(this.#timeAt(event.clientX, track), 0, duration);
      track.setAttribute("data-cl-hover", "");
      track.style.setProperty("--calmlens-pointer", percent(time, duration));
    }
    const drag = this.#drag;
    if (!drag || event.pointerId !== drag.pointer) return;
    if (!drag.moving) {
      if (Math.abs(event.clientX - drag.startX) < TOUCH_SLOP) return;
      drag.moving = true;
      track.setAttribute("data-cl-dragging", "");
    }
    const time = this.#timeAt(event.clientX, track) + drag.offset;
    if (drag.edge) this.#trim(drag.edge, time);
    else {
      this.#preview = clamp(time, 0, duration);
      this.#show();
    }
  }

  #up(event: PointerEvent, track: HTMLElement): void {
    const drag = this.#drag;
    if (!drag || event.pointerId !== drag.pointer) return;
    const time = this.#timeAt(event.clientX, track);
    this.#cancel(track);
    if (!drag.edge) this.#seek(time);
  }

  #cancel(track: HTMLElement): void {
    if (!this.#drag) return;
    this.#drag = undefined;
    this.#preview = undefined;
    track.removeAttribute("data-cl-dragging");
    this.#show();
  }
}

const setAttribute = (element: Element, name: string, value: string) => {
  if (element.getAttribute(name) !== value) element.setAttribute(name, value);
};

/** Where a key moves a slider to, if it's one of a slider's. Time runs left to right everywhere. */
const keyTarget = (
  event: KeyboardEvent,
  from: number,
  step: number,
  page: number,
  duration: number,
): number | undefined => {
  const to = {
    ArrowRight: from + step,
    ArrowUp: from + step,
    ArrowLeft: from - step,
    ArrowDown: from - step,
    PageUp: from + page,
    PageDown: from - page,
    Home: 0,
    End: duration,
  }[event.key];
  if (to !== undefined) event.preventDefault();
  return to;
};
