// What `<calmlens-asset>` shows for each kind of asset, for a page or for a server's HTML.
import { type AssetView, getPeakHeights } from "./Asset";
import { widgetButtons } from "./Button";
import type { Child, Draw } from "./Dom";
import type { WidgetIcons } from "./Icons";
import { type CalmLensMessages, formatMessage } from "./Messages";

export interface AssetContentOptions {
  alt: string;
  messages: CalmLensMessages;
  icons?: WidgetIcons;
  /** The asset's name, for a website with no `alt` or link. */
  name?: string;
  sizes?: string;
  lazy?: boolean;
  fetchPriority?: string;
  controls?: boolean;
  autoPlay?: boolean;
  muted?: boolean;
  loop?: boolean;
}

/** The blurred image shown behind another, or behind a notice. */
export const drawPlaceholder = ({ el }: Draw, view: AssetView) =>
  "placeholderUrl" in view && view.placeholderUrl
    ? el("img", {
        "data-cl-part": "asset-placeholder",
        src: view.placeholderUrl,
        alt: "",
        "aria-hidden": "true",
      })
    : undefined;

const drawImage = (
  { el }: Draw,
  view: Extract<AssetView, { kind: "image" | "website" }>,
  { alt, sizes, lazy, fetchPriority }: AssetContentOptions,
) =>
  el("img", {
    "data-cl-part": "asset-content",
    // Before `srcset` and `src`, so a lazy image isn't fetched eagerly.
    loading: lazy ? "lazy" : undefined,
    sizes: view.srcSet ? (sizes ?? (lazy ? "auto, 100vw" : "100vw")) : undefined,
    srcset: view.srcSet,
    src: view.src,
    alt,
    width: view.width,
    height: view.height,
    decoding: "async",
    fetchpriority: fetchPriority,
  });

/** Audio's progress drawn over its waveform; decorative, as the audio's own controls report it. */
const drawProgress = ({ el }: Draw, peaks: readonly number[]) => {
  const bars = (played: boolean) =>
    el(
      "div",
      { "data-cl-part": "asset-peaks", "data-cl-played": played },
      getPeakHeights(peaks).map((height) => el("span", { style: `height: ${height}%` })),
    );
  return el(
    "div",
    {
      "data-cl-part": "asset-progress",
      "aria-hidden": "true",
      style: "--calmlens-played: 0%",
    },
    [bars(false), bars(true)],
  );
};

const drawMedia = (
  { el }: Draw,
  view: Extract<AssetView, { kind: "video" | "audio" }>,
  { alt, messages, controls, autoPlay, muted, loop }: AssetContentOptions,
) =>
  el(
    view.kind,
    {
      "data-cl-part": "asset-content",
      // A stream sets the element's source itself.
      src: view.stream ? undefined : view.src,
      poster: view.kind === "video" ? view.poster : undefined,
      controls,
      autoplay: autoPlay,
      muted,
      loop,
      playsinline: view.kind === "video",
      preload: "metadata",
      // The captions come from the CDN, another origin: a track loads only through CORS.
      crossorigin: view.captions ? "anonymous" : undefined,
      "aria-label": alt || undefined,
    },
    [
      view.captions &&
        el("track", {
          kind: "captions",
          src: view.captions.src,
          srclang: view.captions.language,
          label: messages.captions,
          default: true,
        }),
    ],
  ) as HTMLVideoElement | HTMLAudioElement;

/** A website's screenshot in a region that scrolls, below a link to it. */
const drawWebsite = (
  draw: Draw,
  view: Extract<AssetView, { kind: "website" }>,
  options: AssetContentOptions,
) => {
  const { el } = draw;
  const { alt, messages, name } = options;
  const host = view.link && new URL(view.link).host;
  return [
    host &&
      el("div", { "data-cl-part": "asset-bar" }, [
        el(
          "a",
          {
            ...widgetButtons.website,
            href: view.link,
            target: "_blank",
            rel: "noopener noreferrer nofollow",
          },
          [formatMessage(messages.openWebsite, { host })],
        ),
      ]),
    el(
      "div",
      {
        "data-cl-part": "asset-scroll",
        role: "region",
        "aria-label":
          alt || host || name || messages.openWebsite.replace(/\{host\}/g, "").trim() || undefined,
        tabindex: 0,
      },
      [drawImage(draw, view, options)],
    ),
  ];
};

/**
 * The content for each kind of view, without its placeholder. A viewer draws documents, text and
 * spreadsheets, and a file's icon goes in the element made for it.
 */
export const drawAssetContent = (
  draw: Draw,
  view: AssetView,
  options: AssetContentOptions,
): Child[] => {
  const { el, icon } = draw;
  const { alt, icons, messages } = options;
  const notice = (...children: Child[]) => el("div", { "data-cl-part": "asset-notice" }, children);
  switch (view.kind) {
    case "unavailable":
      return [
        notice(
          el("p", {}, [
            icon("unavailable", icons),
            el("span", { "data-cl-part": "asset-label" }, [messages.unavailable]),
          ]),
        ),
      ];
    case "age-restricted":
      return [
        notice(
          el("strong", {}, [messages.sensitiveTitle]),
          el("p", {}, [messages.sensitiveBody]),
          el("button", widgetButtons.reveal, [messages.reveal]),
        ),
      ];
    case "image":
      return [drawImage(draw, view, options)];
    case "website":
      return drawWebsite(draw, view, options);
    case "video":
      return [drawMedia(draw, view, options)];
    case "audio":
      return [
        (view.waveformUrl || view.peaks) &&
          el("div", { "data-cl-part": "asset-waveform" }, [
            view.waveformUrl &&
              el("img", {
                "data-cl-part": "asset-wave",
                src: view.waveformUrl,
                alt: "",
                "aria-hidden": "true",
              }),
            view.peaks && drawProgress(draw, view.peaks),
          ]),
        drawMedia(draw, view, options),
      ];
    case "document":
    case "text":
    case "spreadsheet":
      return [el("div", { "data-cl-part": "asset-viewer" })];
    case "file":
      return [
        el("span", {
          "data-cl-part": "asset-file",
          role: "img",
          "aria-label": alt || undefined,
          "aria-hidden": alt ? undefined : "true",
        }),
      ];
    default:
      return [];
  }
};
