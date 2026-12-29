// Skinnable light-DOM video player chrome, keyboard shortcuts, and VTT hover thumbnail preview.
// Built strictly with DOM creation (zero innerHTML / Trusted-Types-safe).

import { clearClassNames, syncClassNames, type WidgetClassNames } from "./ClassNames";
import { el } from "./Dom";
import type { WidgetIcons } from "./Icons";
import { clearLocaleAttributes, type LocaleInput, syncLocaleAttributes } from "./Locale";
import type { CalmLensMessages } from "./Messages";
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

/**
 * Mounts skinnable, accessible light-DOM video controls beneath `video` inside `options.container`,
 * optionally showing WebVTT hover preview thumbnails along the scrubber.
 */
export const mountVideoChrome = (
  video: HTMLVideoElement,
  initial: VideoChromeOptions,
): VideoChrome => {
  let options: VideoChromeOptions = { ...initial };
  let cues: VttThumbnailCue[] = [];
  let thumbAbort: AbortController | undefined;
  let loadedThumbUrl: string | undefined;

  const abort = new AbortController();
  const { signal } = abort;
  const { container } = initial;

  container.setAttribute("data-cl-part", "video-frame");
  if (!container.hasAttribute("tabindex")) container.tabIndex = 0;

  const playBtn = el("button", {
    type: "button",
    "data-cl-part": "video-play",
    "aria-label": "Play",
  });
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
      "aria-label": "Seek",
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
    "aria-label": "Mute",
    "aria-pressed": "false",
  });
  const volumeInput = el("input", {
    type: "range",
    "data-cl-part": "video-volume",
    min: "0",
    max: "1",
    step: "0.05",
    "aria-label": "Volume",
  }) as HTMLInputElement;
  const speedBtn = el(
    "button",
    {
      type: "button",
      "data-cl-part": "video-speed",
      "aria-label": "Playback speed",
    },
    ["1x"],
  );
  const captionsBtn = el(
    "button",
    {
      type: "button",
      "data-cl-part": "video-captions",
      "aria-label": "Captions",
      "aria-pressed": "false",
    },
    ["CC"],
  );
  const pipBtn = el(
    "button",
    {
      type: "button",
      "data-cl-part": "video-pip",
      "aria-label": "Picture in picture",
    },
    ["PiP"],
  );
  pipBtn.hidden = typeof video.requestPictureInPicture !== "function";

  const fullscreenBtn = el(
    "button",
    {
      type: "button",
      "data-cl-part": "video-fullscreen",
      "aria-label": "Fullscreen",
    },
    ["FS"],
  );

  const controlsBar = el(
    "div",
    { "data-cl-part": "video-controls", role: "group", "aria-label": "Video controls" },
    [
      playBtn,
      scrubber,
      timeDisplay,
      muteBtn,
      volumeInput,
      speedBtn,
      captionsBtn,
      pipBtn,
      fullscreenBtn,
    ],
  );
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
    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
    const current = Number.isFinite(video.currentTime) ? video.currentTime : 0;
    const playedPct = duration > 0 ? clamp((current / duration) * 100, 0, 100) : 0;
    const bufferedEnd =
      video.buffered && video.buffered.length > 0
        ? video.buffered.end(video.buffered.length - 1)
        : 0;
    const bufferedPct = duration > 0 ? clamp((bufferedEnd / duration) * 100, 0, 100) : 0;

    playBtn.textContent = video.paused ? "Play" : "Pause";
    playBtn.setAttribute("aria-label", video.paused ? "Play" : "Pause");
    playBtn.setAttribute("aria-pressed", String(!video.paused));

    muteBtn.textContent = video.muted || video.volume === 0 ? "Unmute" : "Mute";
    muteBtn.setAttribute("aria-label", video.muted || video.volume === 0 ? "Unmute" : "Mute");
    muteBtn.setAttribute("aria-pressed", String(video.muted || video.volume === 0));

    volumeInput.value = String(video.muted ? 0 : video.volume);
    speedBtn.textContent = `${video.playbackRate || 1}x`;

    playedBar.style.width = `${playedPct}%`;
    bufferedBar.style.width = `${bufferedPct}%`;
    scrubber.setAttribute("aria-valuemax", String(Math.round(duration)));
    scrubber.setAttribute("aria-valuenow", String(Math.round(current)));
    scrubber.setAttribute("aria-valuetext", `${formatTime(current)} of ${formatTime(duration)}`);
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
    thumbPreview.hidden = false;
    thumbPreview.style.left = `${ratio * 100}%`;
    thumbTime.textContent = formatTime(time);
    thumbImage.style.backgroundImage = `url("${cue.url.replaceAll('"', '\\"')}")`;
    if (
      cue.width !== undefined &&
      cue.height !== undefined &&
      cue.x !== undefined &&
      cue.y !== undefined
    ) {
      thumbImage.style.width = `${cue.width}px`;
      thumbImage.style.height = `${cue.height}px`;
      thumbImage.style.backgroundPosition = `-${cue.x}px -${cue.y}px`;
      thumbImage.style.backgroundSize = "auto";
    } else {
      thumbImage.style.width = "160px";
      thumbImage.style.height = "90px";
      thumbImage.style.backgroundPosition = "center";
      thumbImage.style.backgroundSize = "cover";
    }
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
