import { ASSET_PROPERTIES, CalmLensAssetElement } from "../asset/Elements";
import { renderAssetPreview } from "../ElementPreviews";
import { el } from "../ui/Dom";
import { resolveLocaleMessages } from "../ui/Locale";
import { resolveMessages } from "../ui/Messages";
import type { AssetProps } from "../ui/Props";
import { type HostedWidget, hostElement, takeDefaults } from "./Hosted";

export interface AssetHostOptions extends AssetProps {
  /** Returns your own notice for an asset that isn't available. */
  renderUnavailable?: () => Node;
  /** Returns your own age notice. Call `confirm` from its reveal button. */
  renderAgeGate?: (props: { placeholderUrl?: string; confirm: () => void }) => Node;
}
export interface AssetHandle {
  /** Plays the video or audio shown. */
  play(): Promise<void> | undefined;
  pause(): void;
}

const playerOf = (root: HTMLElement) =>
  root.querySelector<HTMLMediaElement>(
    'video[data-cl-part="asset-content"], audio[data-cl-part="asset-content"]',
  );

/** The age notice with no button, for a page with no age check to start. */
const noticeOnly = (title: string, body: string) => () =>
  el("figcaption", { "data-cl-part": "asset-notice" }, [
    el("strong", {}, [title]),
    el("p", {}, [body]),
  ]);

/** One for each text, so the asset isn't drawn again for an equal notice. */
const notices = /* @__PURE__ */ new Map<string, () => Node>();
const noticeFor = ({ messages, locale }: Pick<AssetProps, "messages" | "locale">) => {
  const { sensitiveTitle, sensitiveBody } = resolveMessages(
    resolveLocaleMessages("uploader", locale, messages),
  );
  const key = JSON.stringify([sensitiveTitle, sensitiveBody]);
  const notice = notices.get(key) ?? noticeOnly(sensitiveTitle, sensitiveBody);
  notices.set(key, notice);
  return notice;
};

export const hostedAsset: HostedWidget<AssetHostOptions, AssetHandle> = /* @__PURE__ */ hostElement<
  AssetHostOptions,
  AssetHandle
>({
  name: "asset",
  element: () => CalmLensAssetElement,
  optionNames: [
    "src",
    "display",
    "viewerClaims",
    "info",
    "alt",
    "fit",
    "aspectRatio",
    "lazy",
    "fetchPriority",
    "image",
    "video",
    "document",
    "spreadsheet",
    "onExpired",
    "messages",
    "locale",
    "classNames",
    "icons",
    "renderUnavailable",
    "renderAgeGate",
  ],
  properties: ASSET_PROPERTIES,
  defaults: { lazy: true, controls: true, stream: true },
  events: {
    onLoad: "calmlens-load",
    onError: "calmlens-error",
    onAvailabilityChange: "calmlens-availability-change",
    onAgeConfirmRequest: "calmlens-age-confirm-request",
    onPlay: "calmlens-play",
    onEnded: "calmlens-ended",
    onTimeUpdate: "calmlens-timeupdate",
  },
  methods: {
    play: (root) => playerOf(root)?.play(),
    pause: (root) => playerOf(root)?.pause(),
  },
  withDefaults: /* @__PURE__ */ takeDefaults("viewerClaims", "messages"),
  toProperties: ({ image, video, document, spreadsheet, ...options }) => ({
    ...options,
    ...image,
    ...video,
    ...document,
    ...spreadsheet,
    renderAgeGate:
      options.renderAgeGate ?? (options.onAgeConfirmRequest ? undefined : noticeFor(options)),
  }),
  preview: renderAssetPreview,
});
