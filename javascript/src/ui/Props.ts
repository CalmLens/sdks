import type { AssetAvailability } from "../client/CalmLensTypes";
import type { AssetOptions } from "./Asset";
import type { WidgetClassNames } from "./ClassNames";
import type { WidgetIcons } from "./Icons";
import type { LocaleInput } from "./Locale";
import type { CalmLensMessages } from "./Messages";
import type { SiteTheme, SiteThemeFont } from "./SiteTheme";
import type { UploadController, UploadControllerOptions, UploadFile } from "./UploadController";

/** Props every framework's uploader takes, on top of the upload options. */
export interface UploaderDisplayOptions<F extends UploadFile = UploadFile> {
  disabled?: boolean;
  /**
   * Makes the file picker open the camera on phones: `user` for the front camera, `environment`
   * for the back. To offer both, use `camera` instead.
   */
  capture?: "user" | "environment";
  /**
   * Adds a button that opens the back camera, beside the file picker, on phones and tablets
   * (devices whose main pointer is touch). Defaults to `false`.
   */
  camera?: boolean;
  /**
   * Renders the uploader inside a modal `<dialog>` opened by a trigger button.
   */
  modal?: boolean;
  /** Label for the trigger button when `modal` is enabled. */
  triggerLabel?: string;
  /**
   * The site's theme, as the comments widget draws it: light and dark palettes (`primary` and
   * `surface`), corner radius and colour scheme. Its colours are worked out for contrast, and the
   * uploader sits on your page's background. Leave it out for the theme of the uploader's site,
   * which the uploader reads once shown, or pass `null` for none.
   */
  theme?: SiteTheme | null;
  /** The theme's font (`null` for your page's), in place of the site's. */
  font?: SiteThemeFont;
  /** Replaces some or all of the text the uploader shows. */
  messages?: Partial<CalmLensMessages>;
  /** The language of the uploader's text: a registered tag, such as `"es"`, or a `CalmLensLocale`. */
  locale?: LocaleInput;
  icons?: WidgetIcons;
  /** Your own CSS classes by part name, with `root` for the uploader's element. */
  classNames?: WidgetClassNames;
  /**
   * Shows this upload queue instead of creating one, such as `useCalmLensUpload`'s `controller`,
   * so your app can read the picked files and call `start()`. The upload options then come from
   * the controller, and the uploader leaves its uploads running when it unmounts.
   */
  controller?: UploadController<F>;
}

export type UploaderProps<F extends UploadFile = UploadFile> = UploadControllerOptions<F> &
  UploaderDisplayOptions<F>;

/** Props every framework's `CalmLensAsset` takes, on top of the asset options. */
export interface AssetDisplayOptions {
  /**
   * Describes an image or still, and labels video, audio, documents, text and file icons.
   * Defaults to the asset's own alt text once its info loads, while the viewer can see the
   * content; `""` marks a decorative image and keeps that alt text off.
   */
  alt?: string;
  /** How the content fills its box: `contain` (default) or `cover`. */
  fit?: "contain" | "cover";
  /** Width divided by height, which reserves the box's size before the info arrives. */
  aspectRatio?: number;
  /** Load images only when they near the viewport. Defaults to `true`. */
  lazy?: boolean;
  fetchPriority?: "high" | "low" | "auto";
  /** Replaces some or all of the text the component shows. */
  messages?: Partial<CalmLensMessages>;
  /** The language of the component's text: a registered tag, such as `"es"`, or a `CalmLensLocale`. */
  locale?: LocaleInput;
  /** Your own CSS classes by part name, with `root` for the component's element. */
  classNames?: WidgetClassNames;
}

/** What `CalmLensAsset` reports, in every binding (as callbacks, events or `on*` props). */
export interface AssetEventHandlers {
  /** The content shown loaded: an image, a player's metadata, or a viewer's content. */
  onLoad?: () => void;
  /** The content couldn't be shown, after any refresh of the asset URL. */
  onError?: (error: Error) => void;
  /** The viewer's availability became known or changed, from the info or the CDN's refusal. */
  onAvailabilityChange?: (availability: AssetAvailability) => void;
  /**
   * The viewer pressed the reveal button on age-restricted content. Run your app's age check,
   * then render again with `viewerClaims.ageConfirmed`. Without it, the notice has no button.
   */
  onAgeConfirmRequest?: () => void;
  onPlay?: () => void;
  onEnded?: () => void;
  /** Video or audio played on, with its position in seconds. */
  onTimeUpdate?: (currentTime: number) => void;
}

export type AssetProps = AssetOptions & AssetDisplayOptions & AssetEventHandlers;

/** The size of the file icon shown for an asset with nothing else to show. */
export const ASSET_FILE_ICON_SIZE = 64;
