"use client";

import { createContext, useContext } from "react";
import type { ViewerClaims } from "../client/CalmLensTypes";
import type { WidgetClassNames } from "./ClassNames";
import type { WidgetIcons } from "./Icons";
import type { LocaleInput } from "./Locale";
import type { CalmLensMessages } from "./Messages";
import type { SiteTheme } from "./SiteTheme";
import type { CalmLensProvidedOptions, UploadFile } from "./UploadController";

export interface CalmLensContextValue<F extends UploadFile = File>
  extends CalmLensProvidedOptions<F> {
  /** Viewer claims shared across asset, image, video, and viewer components. */
  viewerClaims?: ViewerClaims;
  /** Default site theme for uploaders, composer, and media picker. Pass `null` to disable. */
  theme?: SiteTheme | null;
  /** Default UI messages for uploaders, assets, and viewers. */
  messages?: Partial<CalmLensMessages>;
  /** Custom icon paths merged across widgets. */
  icons?: WidgetIcons;
  /** Extra CSS classes merged across widgets by part name (`root` for the widget container). */
  classNames?: WidgetClassNames;
  /** Default locale tag or `CalmLensLocale` pack shared across widgets. */
  locale?: LocaleInput;
  /** CSP nonce applied to hoisted `<style>` tags injected by widgets. */
  styleNonce?: string;
}

export const CalmLensContext = /* @__PURE__ */ createContext<CalmLensContextValue<any> | undefined>(
  undefined,
);

/** Reads all defaults provided by the nearest `CalmLensProvider`. */
export const useCalmLensContext = <F extends UploadFile = File>():
  | CalmLensContextValue<F>
  | undefined => useContext(CalmLensContext) as CalmLensContextValue<F> | undefined;
