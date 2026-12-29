// Skinnable light-DOM video player chrome, keyboard shortcuts, and VTT hover thumbnail preview.
// Built strictly with DOM creation and Icons.ts (zero innerHTML, zero @floating-ui/dom, zero lit-html).

import { clearClassNames, syncClassNames, type WidgetClassNames } from "./ClassNames";
import { el } from "./Dom";
import { createIcon, type IconName, type WidgetIcons } from "./Icons";
import {
  clearLocaleAttributes,
  type LocaleInput,
  resolveLocaleMessages,
  syncLocaleAttributes,
} from "./Locale";
import { type CalmLensMessages, formatMessage, resolveMessages } from "./Messages";
import { findThumbnailCue, loadVttThumbnails, type VttThumbnailCue } from "./VttThumbnails";

const SPEED_STEPS = [1, 1.25, 1.5, 2, 0.75] as const;

const isEditableTarget = (target: EventTarget | null): boolean => {
  if (!target || typeof target !== "object") return false;
  const element = target as { tagName?: string; isContentEditable?: boolean };
  if (element.isContentEditable) return true;
  const tag = element.tagName?.toUpperCase();
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
};

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

const formatTime = (seconds: number): string => {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const whole = Math.floor(seconds);
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const secs = whole % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(secs)}` : `${minutes}:${pad(secs)}`;
};

/**
 * Computes the horizontal center (`left` in px relative to the scrubber) for the hover thumbnail
 * preview so it stays clamped inside the player frame bounds.
 */
export const clampThumbnailLeft = (
  ratio: number,
  scrubberWidth: number,
  thumbWidth: number,
  scrubberOffsetLeft = 0,
  containerWidth = scrubberWidth,
): number => {
  const safeRatio = clamp(ratio, 0, 1);
  const rawLeft = safeRatio * scrubberWidth;
  if (thumbWidth <= 0 || containerWidth <= 0) return rawLeft;
  const halfThumb = thumbWidth / 2;
  const minLeft = halfThumb - scrubberOffsetLeft;
  const maxLeft = containerWidth - halfThumb - scrubberOffsetLeft;
  if (minLeft > maxLeft) return containerWidth / 2 - scrubberOffsetLeft;
  return clamp(rawLeft, minLeft, maxLeft);
};

/**
 * Handles standard video player keyboard shortcuts (`Space`/`k`, `m`, `f`, `c`, `ArrowLeft`/`j`,
 * `ArrowRight`/`l`, `ArrowUp`/`ArrowDown`, `0`–`9`). Returns `true` when the key was handled.
 */
export const handleVideoShortcut = (
  event: KeyboardEvent,
  video: HTMLVideoElement,
  container?: HTMLElement,
): boolean => {
  if (event.ctrlKey || event.metaKey || event.altKey) return false;
  if (isEditableTarget(event.target)) return false;
  const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;

  switch (key) {
    case " ":
    case "k":
      event.preventDefault();
      if (video.paused) void video.play?.();
      else video.pause?.();
      return true;
    case "m":
      event.preventDefault();
      video.muted = !video.muted;
      return true;
    case "f": {
      event.preventDefault();
      const target = container ?? video;
      const doc = video.ownerDocument;
      if (doc?.fullscreenElement) {
        void doc.exitFullscreen?.();
      } else {
        void target.requestFullscreen?.();
      }
      return true;
    }
    case "c": {
      const tracks = video.textTracks;
      if (!tracks || tracks.length === 0) return false;
      const track = tracks[0]!;
      event.preventDefault();
      track.mode = track.mode === "showing" ? "hidden" : "showing";
      return true;
    }
    case "ArrowLeft":
      event.preventDefault();
      video.currentTime = clamp(video.currentTime - 5, 0, duration || Number.POSITIVE_INFINITY);
      return true;
    case "j":
      event.preventDefault();
      video.currentTime = clamp(video.currentTime - 10, 0, duration || Number.POSITIVE_INFINITY);
      return true;
    case "ArrowRight":
      event.preventDefault();
      video.currentTime = clamp(video.currentTime + 5, 0, duration || Number.POSITIVE_INFINITY);
      return true;
    case "l":
      event.preventDefault();
      video.currentTime = clamp(video.currentTime + 10, 0, duration || Number.POSITIVE_INFINITY);
      return true;
    case "ArrowUp":
      event.preventDefault();
      video.volume = clamp(video.volume + 0.1, 0, 1);
      if (video.volume > 0) video.muted = false;
      return true;
    case "ArrowDown":
      event.preventDefault();
      video.volume = clamp(video.volume - 0.1, 0, 1);
      return true;
    default:
      if (/^[0-9]$/.test(key) && duration > 0) {
        event.preventDefault();
        video.currentTime = (Number(key) / 10) * duration;
        return true;
      }
      return false;
  }
};

export interface VideoChromeOptions {
  container: HTMLElement;
  thumbnailsUrl?: string;
  icons?: WidgetIcons;
  messages?: Partial<CalmLensMessages>;
  keyboardShortcuts?: boolean;
  classNames?: WidgetClassNames;
  locale?: LocaleInput;
}

export interface VideoChrome {
  update(options: Partial<Omit<VideoChromeOptions, "container">>): void;
  destroy(): void;
}

const resolveChromeMessages = (
  locale: LocaleInput | undefined,
  overrides: Partial<CalmLensMessages> | undefined,
): CalmLensMessages => resolveMessages(resolveLocaleMessages("uploader", locale, overrides));

/**
 * Mounts skinnable, accessible light-DOM video controls beneath `video` inside `options.container`,
 * optionally showing clamped WebVTT hover preview thumbnails along the scrubber.
 */
export const mountVideoChrome = (
  video: HTMLVideoElement,
  initial: VideoChromeOptions,
): VideoChrome => {
  let options: VideoChromeOptions = { ...initial };
  let cues: VttThumbnailCue[] = [];
  let thumbAbort: AbortController | undefined;
  let loadedThumbUrl: string | undefined;
  const buttonIcons = new WeakMap<HTMLButtonElement, { name: IconName; ref?: WidgetIcons }>();

  const abort = new AbortController();
  const { signal } = abort;
  const { container } = initial;

  const setButtonIcon = (button: HTMLButtonElement, name: IconName) => {
    const current = buttonIcons.get(button);
    if (current && current.name === name && current.ref === options.icons) return;
    button.replaceChildren(createIcon(name, options.icons));
    buttonIcons.set(button, { name, ref: options.icons });
  };

  container.setAttribute("data-cl-part", "video-frame");
  if (!container.hasAttribute("tabindex")) container.tabIndex = 0;

  const playBtn = el("button", {
    type: "button",
    "data-cl-part": "video-play",
    "data-cl-button": "icon",
  }) as HTMLButtonElement;
  const bufferedBar = el("span", { "data-cl-part": "video-buffered", "aria-hidden": "true" });
  const playedBar = el("span", { "data-cl-part": "video-played", "aria-hidden": "true" });
  const thumbPreview = el("div", { "data-cl-part": "video-thumb", hidden: true });
  const thumbTime = el("span", { "data-cl-part": "video-thumb-time" });
  const thumbImage = el("div", { "data-cl-part": "video-thumb-image", "aria-hidden": "true" });
  thumbPreview.append(thumbImage, thumbTime);

  const scrubber = el(
    "div",
    {
      role: "slider",
      tabindex: "0",
      "data-cl-part": "video-scrubber",
      "aria-valuemin": "0",
      "aria-valuemax": "0",
      "aria-valuenow": "0",
      "aria-valuetext": "0:00",
    },
    [bufferedBar, playedBar, thumbPreview],
  );

  const timeDisplay = el("span", { "data-cl-part": "video-time", "aria-live": "off" }, [
    "0:00 / 0:00",
  ]);
  const muteBtn = el("button", {
    type: "button",
    "data-cl-part": "video-mute",
    "data-cl-button": "icon",
    "aria-pressed": "false",
  }) as HTMLButtonElement;
  const volumeInput = el("input", {
    type: "range",
    "data-cl-part": "video-volume",
    min: "0",
    max: "1",
    step: "0.05",
  }) as HTMLInputElement;
  const speedBtn = el(
    "button",
    {
      type: "button",
      "data-cl-part": "video-speed",
    },
    ["1x"],
  ) as HTMLButtonElement;
  const captionsBtn = el("button", {
    type: "button",
    "data-cl-part": "video-captions",
    "data-cl-button": "icon",
    "aria-pressed": "false",
  }) as HTMLButtonElement;
  const pipBtn = el("button", {
    type: "button",
    "data-cl-part": "video-pip",
    "data-cl-button": "icon",
  }) as HTMLButtonElement;
  pipBtn.hidden = typeof video.requestPictureInPicture !== "function";

  const fullscreenBtn = el("button", {
    type: "button",
    "data-cl-part": "video-fullscreen",
    "data-cl-button": "icon",
  }) as HTMLButtonElement;

  const controlsBar = el("div", { "data-cl-part": "video-controls", role: "group" }, [
    playBtn,
    scrubber,
    timeDisplay,
    muteBtn,
    volumeInput,
    speedBtn,
    captionsBtn,
    pipBtn,
    fullscreenBtn,
  ]);
  container.append(controlsBar);

  const loadThumbnails = (url: string | undefined) => {
    if (url === loadedThumbUrl) return;
    loadedThumbUrl = url;
    thumbAbort?.abort();
    cues = [];
    thumbPreview.hidden = true;
    if (!url) return;
    const local = new AbortController();
    thumbAbort = local;
    void loadVttThumbnails(url, local.signal).then((parsed) => {
      if (local.signal.aborted) return;
      cues = parsed;
    });
  };

  const syncState = () => {
    const m = resolveChromeMessages(options.locale, options.messages);
    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
    const current = Number.isFinite(video.currentTime) ? video.currentTime : 0;
    const playedPct = duration > 0 ? clamp((current / duration) * 100, 0, 100) : 0;
    const bufferedEnd =
      video.buffered && video.buffered.length > 0
        ? video.buffered.end(video.buffered.length - 1)
        : 0;
    const bufferedPct = duration > 0 ? clamp((bufferedEnd / duration) * 100, 0, 100) : 0;
    const isMuted = video.muted || video.volume === 0;
    const isFullscreen = Boolean(video.ownerDocument?.fullscreenElement === container);

    const playLabel = video.paused ? m.play : m.pause;
    setButtonIcon(playBtn, video.paused ? "play" : "pause");
    playBtn.setAttribute("aria-label", playLabel);
    playBtn.title = playLabel;
    playBtn.setAttribute("aria-pressed", String(!video.paused));

    const muteLabel = isMuted ? m.unmute : (m.mute ?? "Mute");
    setButtonIcon(muteBtn, isMuted ? "muted" : "volume");
    muteBtn.setAttribute("aria-label", muteLabel);
    muteBtn.title = muteLabel;
    muteBtn.setAttribute("aria-pressed", String(isMuted));

    const volumeLabel = m.volume ?? "Volume";
    volumeInput.setAttribute("aria-label", volumeLabel);
    volumeInput.value = String(video.muted ? 0 : video.volume);

    const speedLabel = m.playbackSpeed ?? "Playback speed";
    speedBtn.setAttribute("aria-label", speedLabel);
    speedBtn.title = speedLabel;
    speedBtn.textContent = `${video.playbackRate || 1}x`;

    setButtonIcon(captionsBtn, "captions");
    captionsBtn.setAttribute("aria-label", m.captions);
    captionsBtn.title = m.captions;

    const pipLabel = m.pip ?? "Picture in picture";
    setButtonIcon(pipBtn, "pip");
    pipBtn.setAttribute("aria-label", pipLabel);
    pipBtn.title = pipLabel;

    const fsLabel = isFullscreen
      ? (m.exitFullscreen ?? "Exit fullscreen")
      : (m.fullscreen ?? "Fullscreen");
    setButtonIcon(fullscreenBtn, isFullscreen ? "exitFullscreen" : "fullscreen");
    fullscreenBtn.setAttribute("aria-label", fsLabel);
    fullscreenBtn.title = fsLabel;
    fullscreenBtn.setAttribute("aria-pressed", String(isFullscreen));

    controlsBar.setAttribute("aria-label", m.videoControls ?? "Video controls");

    playedBar.style.width = `${playedPct}%`;
    bufferedBar.style.width = `${bufferedPct}%`;
    scrubber.setAttribute("aria-label", m.audioPosition);
    scrubber.setAttribute("aria-valuemax", String(Math.round(duration)));
    scrubber.setAttribute("aria-valuenow", String(Math.round(current)));
    scrubber.setAttribute(
      "aria-valuetext",
      formatMessage(m.audioTime, { time: formatTime(current), duration: formatTime(duration) }),
    );
    timeDisplay.textContent = `${formatTime(current)} / ${formatTime(duration)}`;

    const tracks = video.textTracks;
    const hasTracks = Boolean(tracks && tracks.length > 0);
    captionsBtn.hidden = !hasTracks;
    if (hasTracks) {
      const showing = tracks[0]!.mode === "showing";
      captionsBtn.setAttribute("aria-pressed", String(showing));
    }

    syncLocaleAttributes(container, options.locale);
    syncClassNames(container, options.classNames);
  };

  const seekToPointer = (clientX: number) => {
    const rect = scrubber.getBoundingClientRect();
    if (!rect.width || !Number.isFinite(video.duration) || video.duration <= 0) return;
    const ratio = clamp((clientX - rect.left) / rect.width, 0, 1);
    video.currentTime = ratio * video.duration;
  };

  const updateHoverPreview = (clientX: number) => {
    const rect = scrubber.getBoundingClientRect();
    if (
      !rect.width ||
      !Number.isFinite(video.duration) ||
      video.duration <= 0 ||
      cues.length === 0
    ) {
      thumbPreview.hidden = true;
      return;
    }
    const ratio = clamp((clientX - rect.left) / rect.width, 0, 1);
    const time = ratio * video.duration;
    const cue = findThumbnailCue(cues, time);
    if (!cue) {
      thumbPreview.hidden = true;
      return;
    }
    const imageWidth =
      cue.width !== undefined &&
      cue.height !== undefined &&
      cue.x !== undefined &&
      cue.y !== undefined
        ? cue.width
        : 160;
    const imageHeight =
      cue.width !== undefined &&
      cue.height !== undefined &&
      cue.x !== undefined &&
      cue.y !== undefined
        ? cue.height
        : 90;
    thumbPreview.hidden = false;
    thumbTime.textContent = formatTime(time);
    thumbImage.style.backgroundImage = `url("${cue.url.replaceAll('"', '\\"')}")`;
    thumbImage.style.width = `${imageWidth}px`;
    thumbImage.style.height = `${imageHeight}px`;
    if (
      cue.width !== undefined &&
      cue.height !== undefined &&
      cue.x !== undefined &&
      cue.y !== undefined
    ) {
      thumbImage.style.backgroundPosition = `-${cue.x}px -${cue.y}px`;
      thumbImage.style.backgroundSize = "auto";
    } else {
      thumbImage.style.backgroundPosition = "center";
      thumbImage.style.backgroundSize = "cover";
    }
    const containerRect = container.getBoundingClientRect();
    const scrubberOffsetLeft = containerRect.width > 0 ? rect.left - containerRect.left : 0;
    const containerWidth = containerRect.width > 0 ? containerRect.width : rect.width;
    const thumbWidth = thumbPreview.getBoundingClientRect().width || imageWidth + 8;
    const leftPx = clampThumbnailLeft(
      ratio,
      rect.width,
      thumbWidth,
      scrubberOffsetLeft,
      containerWidth,
    );
    thumbPreview.style.left = `${Math.round(leftPx)}px`;
  };

  playBtn.addEventListener(
    "click",
    () => {
      if (video.paused) void video.play?.();
      else video.pause?.();
    },
    { signal },
  );
  muteBtn.addEventListener(
    "click",
    () => {
      video.muted = !video.muted;
    },
    { signal },
  );
  volumeInput.addEventListener(
    "input",
    () => {
      const value = clamp(Number(volumeInput.value), 0, 1);
      video.volume = value;
      video.muted = value === 0;
    },
    { signal },
  );
  speedBtn.addEventListener(
    "click",
    () => {
      const idx = SPEED_STEPS.indexOf(video.playbackRate as (typeof SPEED_STEPS)[number]);
      video.playbackRate = SPEED_STEPS[(idx + 1) % SPEED_STEPS.length]!;
    },
    { signal },
  );
  captionsBtn.addEventListener(
    "click",
    () => {
      const track = video.textTracks?.[0];
      if (!track) return;
      track.mode = track.mode === "showing" ? "hidden" : "showing";
      syncState();
    },
    { signal },
  );
  pipBtn.addEventListener(
    "click",
    () => {
      const doc = video.ownerDocument;
      if (doc?.pictureInPictureElement) void doc.exitPictureInPicture?.();
      else void video.requestPictureInPicture?.();
    },
    { signal },
  );
  fullscreenBtn.addEventListener(
    "click",
    () => {
      const doc = video.ownerDocument;
      if (doc?.fullscreenElement) void doc.exitFullscreen?.();
      else void container.requestFullscreen?.();
    },
    { signal },
  );
  video.ownerDocument?.addEventListener("fullscreenchange", syncState, { signal });
  scrubber.addEventListener("pointerdown", (event) => seekToPointer(event.clientX), { signal });
  scrubber.addEventListener("pointermove", (event) => updateHoverPreview(event.clientX), {
    signal,
  });
  scrubber.addEventListener(
    "pointerleave",
    () => {
      thumbPreview.hidden = true;
    },
    { signal },
  );
  scrubber.addEventListener(
    "keydown",
    (event) => {
      const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        video.currentTime = clamp(video.currentTime - 5, 0, duration || Number.POSITIVE_INFINITY);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        video.currentTime = clamp(video.currentTime + 5, 0, duration || Number.POSITIVE_INFINITY);
      }
    },
    { signal },
  );
  container.addEventListener(
    "keydown",
    (event) => {
      if (options.keyboardShortcuts === false) return;
      handleVideoShortcut(event, video, container);
    },
    { signal },
  );

  for (const eventName of [
    "play",
    "pause",
    "ended",
    "timeupdate",
    "progress",
    "durationchange",
    "volumechange",
    "ratechange",
    "loadedmetadata",
  ]) {
    video.addEventListener(eventName, syncState, { signal });
  }

  loadThumbnails(options.thumbnailsUrl);
  syncState();

  return {
    update(next) {
      options = { ...options, ...next };
      loadThumbnails(options.thumbnailsUrl);
      syncState();
    },
    destroy() {
      abort.abort();
      thumbAbort?.abort();
      controlsBar.remove();
      clearClassNames(container);
      clearLocaleAttributes(container);
    },
  };
};

/** CalmLens's controls for a `<video>` that a framework draws, from what each render asks for. */
export class VideoChromeSync {
  #video?: HTMLVideoElement;
  #chrome?: VideoChrome;

  /** Shows the controls in `container`, or takes them away when there's none. */
  update(
    video: HTMLVideoElement | null | undefined,
    container: HTMLElement | null | undefined,
    options: Omit<VideoChromeOptions, "container">,
  ): void {
    if (!video || !container) {
      this.stop();
    } else if (this.#chrome && this.#video === video) {
      this.#chrome.update(options);
    } else {
      this.stop();
      this.#video = video;
      this.#chrome = mountVideoChrome(video, { container, ...options });
    }
  }

  stop(): void {
    this.#chrome?.destroy();
    this.#chrome = undefined;
    this.#video = undefined;
  }
}
